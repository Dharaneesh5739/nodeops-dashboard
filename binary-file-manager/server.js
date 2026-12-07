import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { access, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const binaryDirectory = path.resolve(directory, '..', 'data', 'binary-files')
const maximumFileSize = 10 * 1024 * 1024
const maximumMetadataSize = 1024 * 1024
const previewSize = 256
const staticPages = new Map([
  ['/', { file: new URL('./web/index.html', import.meta.url), type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: new URL('./web/styles.css', import.meta.url), type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: new URL('./web/app.js', import.meta.url), type: 'text/javascript; charset=utf-8' }],
])

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(data))
}

function httpError(message, statusCode) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function safeFileName(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw httpError('A file name is required', 400)
  }
  if (value.includes('/') || value.includes('\\')) {
    throw httpError('File names cannot contain a path', 400)
  }

  const name = value
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0)
      return /[<>:"|?*]/.test(character) || code < 32 || code === 127 ? '_' : character
    })
    .join('')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120)
  if (!name || name === '.' || name === '..') {
    throw httpError('The file name is not valid', 400)
  }
  return name
}

function hexRows(buffer) {
  const preview = buffer.subarray(0, previewSize)
  const rows = []
  for (let offset = 0; offset < preview.length; offset += 16) {
    const bytes = preview.subarray(offset, Math.min(offset + 16, preview.length))
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(' ')
    const ascii = Array.from(bytes, (byte) => byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.').join('')
    rows.push({
      offset: offset.toString(16).padStart(8, '0'),
      hex,
      ascii,
    })
  }
  return rows
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumMetadataSize) {
      throw httpError('Request body is too large', 413)
    }
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } catch {
    throw httpError('Request body must be valid JSON', 400)
  }
}

async function readBinaryBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumFileSize) {
      throw httpError('Binary files cannot be larger than 10 MB', 413)
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

async function writeBinaryFile(name, buffer) {
  const filePath = path.join(binaryDirectory, name)
  const temporaryPath = path.join(binaryDirectory, `.${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, buffer, { flag: 'wx' })
    await rename(temporaryPath, filePath)
  } finally {
    await rm(temporaryPath, { force: true })
  }
  const fileStats = await stat(filePath)
  return { name, size: fileStats.size, updatedAt: fileStats.mtime.toISOString() }
}

async function listBinaryFiles() {
  const entries = await readdir(binaryDirectory, { withFileTypes: true })
  const files = await Promise.all(entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map(async (entry) => {
      const fileStats = await stat(path.join(binaryDirectory, entry.name))
      return {
        name: entry.name,
        size: fileStats.size,
        updatedAt: fileStats.mtime.toISOString(),
      }
    }))
  return files.sort((left, right) => left.name.localeCompare(right.name))
}

async function createFromHex(request, response) {
  const details = await readJsonBody(request)
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    throw httpError('File details must be an object', 400)
  }
  const name = safeFileName(details.name)
  if (typeof details.hex !== 'string') {
    throw httpError('Hex data must be a string', 400)
  }
  const hex = details.hex.replace(/\s+/g, '')
  if (hex.length % 2 !== 0 || !/^[\da-f]*$/i.test(hex)) {
    throw httpError('Enter complete hexadecimal byte pairs, such as 42 49 4E', 400)
  }
  if (hex.length / 2 > maximumFileSize) {
    throw httpError('Binary files cannot be larger than 10 MB', 413)
  }

  const buffer = Buffer.from(hex, 'hex')
  const file = await writeBinaryFile(name, buffer)
  sendJson(response, 201, file)
}

async function uploadBinaryFile(request, response, encodedName) {
  let requestedName
  try {
    requestedName = decodeURIComponent(encodedName)
  } catch {
    throw httpError('File name encoding is invalid', 400)
  }
  const name = safeFileName(requestedName)
  const buffer = await readBinaryBody(request)
  const file = await writeBinaryFile(name, buffer)
  sendJson(response, 201, file)
}

async function getBinaryFile(response, encodedName) {
  let requestedName
  try {
    requestedName = decodeURIComponent(encodedName)
  } catch {
    throw httpError('File name encoding is invalid', 400)
  }
  const name = safeFileName(requestedName)
  const filePath = path.join(binaryDirectory, name)
  const fileStats = await stat(filePath)
  if (fileStats.size > maximumFileSize) {
    throw httpError('Binary files cannot be larger than 10 MB', 413)
  }
  const buffer = await readFile(filePath)
  sendJson(response, 200, {
    name,
    size: buffer.length,
    updatedAt: fileStats.mtime.toISOString(),
    previewBytes: Math.min(buffer.length, previewSize),
    hasMore: buffer.length > previewSize,
    rows: hexRows(buffer),
  })
}

async function downloadBinaryFile(response, encodedName) {
  let requestedName
  try {
    requestedName = decodeURIComponent(encodedName)
  } catch {
    throw httpError('File name encoding is invalid', 400)
  }
  const name = safeFileName(requestedName)
  const filePath = path.join(binaryDirectory, name)
  const fileStats = await stat(filePath)
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': fileStats.size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
  })
  await pipeline(createReadStream(filePath), response)
}

async function deleteBinaryFile(response, encodedName) {
  let requestedName
  try {
    requestedName = decodeURIComponent(encodedName)
  } catch {
    throw httpError('File name encoding is invalid', 400)
  }
  const name = safeFileName(requestedName)
  await rm(path.join(binaryDirectory, name))
  sendJson(response, 200, { name, deleted: true })
}

async function ensureSampleFile() {
  const samplePath = path.join(binaryDirectory, 'sample-packet.bin')
  try {
    await access(samplePath)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const sample = Buffer.concat([
      Buffer.from([0x42, 0x49, 0x4e, 0x00, 0x01, 0x02, 0xff, 0x10, 0x7f, 0x0a]),
      Buffer.from('Node Buffer binary preview\n', 'utf8'),
    ])
    try {
      await writeFile(samplePath, sample, { flag: 'wx' })
    } catch (writeError) {
      if (writeError.code !== 'EEXIST') throw writeError
    }
  }
}

async function handleRequest(request, response) {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname
    const staticPage = staticPages.get(pathname)
    if (staticPage) {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      response.writeHead(200, {
        'Content-Type': staticPage.type,
        'Cache-Control': 'no-cache',
      })
      response.end(await readFile(staticPage.file))
      return
    }

    if (pathname === '/api/files' && request.method === 'GET') {
      sendJson(response, 200, { files: await listBinaryFiles() })
      return
    }
    if (pathname === '/api/files' && request.method === 'POST') {
      await createFromHex(request, response)
      return
    }

    const downloadMatch = pathname.match(/^\/api\/files\/([^/]+)\/download$/)
    if (downloadMatch && request.method === 'GET') {
      await downloadBinaryFile(response, downloadMatch[1])
      return
    }

    const fileMatch = pathname.match(/^\/api\/files\/([^/]+)$/)
    if (fileMatch) {
      if (request.method === 'GET') {
        await getBinaryFile(response, fileMatch[1])
        return
      }
      if (request.method === 'PUT') {
        await uploadBinaryFile(request, response, fileMatch[1])
        return
      }
      if (request.method === 'DELETE') {
        await deleteBinaryFile(response, fileMatch[1])
        return
      }
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : error.code === 'ENOENT' ? 404 : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Binary file server error' : statusCode === 404 ? 'File not found' : error.message,
    })
  }
}

export function createBinaryFileServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startBinaryFileServer() {
  const port = Number(process.env.PORT ?? 3008)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createBinaryFileServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`Binary file manager listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(binaryDirectory, { recursive: true })
  await ensureSampleFile()
  startBinaryFileServer()
}

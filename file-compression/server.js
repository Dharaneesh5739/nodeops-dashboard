import { createServer } from 'node:http'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createGzip } from 'node:zlib'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const compressionDirectory = path.resolve(directory, '..', 'data', 'compressed')
const maximumMetadataSize = 64 * 1024
const maximumFileSize = 2 * 1024 * 1024 * 1024
const compressions = new Map()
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

function safeFileName(name) {
  const fileName = path.basename(name.replace(/\\/g, '/'))
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .trim()
    .slice(0, 200)
  return fileName || 'untitled-file'
}

function compressionSummary(compression) {
  const progress = compression.status === 'completed'
    ? 100
    : compression.originalSize === 0
      ? 0
      : Math.min(99, Math.floor((compression.originalBytes / compression.originalSize) * 100))

  return {
    id: compression.id,
    name: compression.name,
    originalSize: compression.originalSize,
    originalBytes: compression.originalBytes,
    compressedSize: compression.compressedBytes,
    progress,
    status: compression.status,
    error: compression.error,
    downloadUrl: compression.status === 'completed' ? `/api/compressions/${compression.id}/file` : null,
  }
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
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw httpError('Request body must be valid JSON', 400)
  }
}

async function createCompression(request, response) {
  const details = await readJsonBody(request)
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    throw httpError('File details must be an object', 400)
  }
  if (typeof details.name !== 'string' || details.name.trim() === '') {
    throw httpError('File name is required', 400)
  }
  if (!Number.isSafeInteger(details.size) || details.size < 0 || details.size > maximumFileSize) {
    throw httpError('File size must be between 0 and 2 GB', 400)
  }

  const id = randomUUID()
  const compression = {
    id,
    name: safeFileName(details.name),
    originalSize: details.size,
    originalBytes: 0,
    compressedBytes: 0,
    status: 'awaitingUpload',
    error: null,
    busy: false,
    filePath: path.join(compressionDirectory, `${id}.gz`),
  }
  compressions.set(id, compression)
  sendJson(response, 201, compressionSummary(compression))
}

async function compressUpload(request, response, compression) {
  if (compression.busy) throw httpError('A compression is already in progress', 409)
  if (compression.status !== 'awaitingUpload') {
    throw httpError('This compression is no longer accepting data', 409)
  }

  compression.busy = true
  compression.status = 'compressing'
  const originalCounter = new Transform({
    transform(chunk, encoding, callback) {
      compression.originalBytes += chunk.length
      if (compression.originalBytes > compression.originalSize) {
        callback(httpError('Uploaded data is larger than the declared file size', 400))
        return
      }
      callback(null, chunk)
    },
  })
  const compressedCounter = new Transform({
    transform(chunk, encoding, callback) {
      compression.compressedBytes += chunk.length
      callback(null, chunk)
    },
  })

  try {
    await pipeline(
      request,
      originalCounter,
      createGzip(),
      compressedCounter,
      createWriteStream(compression.filePath, { flags: 'wx' }),
    )
    if (compression.originalBytes !== compression.originalSize) {
      throw httpError(
        `Uploaded data is incomplete: received ${compression.originalBytes} of ${compression.originalSize} bytes`,
        400,
      )
    }
    compression.status = 'completed'
    sendJson(response, 200, compressionSummary(compression))
    console.log(`[Compression] Finished ${compression.name}: ${compression.originalSize} -> ${compression.compressedBytes} bytes`)
  } catch (error) {
    compression.status = 'failed'
    compression.error = error.statusCode ? error.message : 'The file could not be compressed.'
    await rm(compression.filePath, { force: true })
    throw error
  } finally {
    compression.busy = false
  }
}

async function sendCompressedFile(response, compression) {
  if (compression.status !== 'completed') throw httpError('Compression is not complete', 409)
  response.writeHead(200, {
    'Content-Type': 'application/gzip',
    'Content-Length': compression.compressedBytes,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${compression.name}.gz`)}`,
  })
  await pipeline(createReadStream(compression.filePath), response)
}

async function deleteCompression(response, compression) {
  if (compression.busy) throw httpError('Wait for compression to finish before removing it', 409)
  await rm(compression.filePath, { force: true })
  compressions.delete(compression.id)
  sendJson(response, 200, { id: compression.id, deleted: true })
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

    if (pathname === '/api/compressions' && request.method === 'POST') {
      await createCompression(request, response)
      return
    }

    const fileMatch = pathname.match(/^\/api\/compressions\/([0-9a-f-]+)\/file$/i)
    if (fileMatch && request.method === 'GET') {
      const compression = compressions.get(fileMatch[1])
      if (!compression) throw httpError('Compression not found', 404)
      await sendCompressedFile(response, compression)
      return
    }

    const dataMatch = pathname.match(/^\/api\/compressions\/([0-9a-f-]+)\/data$/i)
    if (dataMatch && request.method === 'PUT') {
      const compression = compressions.get(dataMatch[1])
      if (!compression) throw httpError('Compression not found', 404)
      await compressUpload(request, response, compression)
      return
    }

    const compressionMatch = pathname.match(/^\/api\/compressions\/([0-9a-f-]+)$/i)
    if (compressionMatch) {
      const compression = compressions.get(compressionMatch[1])
      if (!compression) throw httpError('Compression not found', 404)
      if (request.method === 'GET') {
        sendJson(response, 200, compressionSummary(compression))
        return
      }
      if (request.method === 'DELETE') {
        await deleteCompression(response, compression)
        return
      }
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Compression server error' : error.message,
    })
  }
}

export function createCompressionServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startCompressionServer() {
  const port = Number(process.env.PORT ?? 3007)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createCompressionServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`File compression dashboard listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(compressionDirectory, { recursive: true })
  startCompressionServer()
}

import { createServer } from 'node:http'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const uploadDirectory = path.resolve(directory, '..', 'data', 'uploads')
const chunkSize = 1024 * 1024
const maximumMetadataSize = 64 * 1024
const uploads = new Map()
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

function uploadSummary(upload) {
  return {
    id: upload.id,
    name: upload.name,
    size: upload.size,
    type: upload.type,
    receivedBytes: upload.receivedBytes,
    status: upload.status,
    createdAt: upload.createdAt,
    downloadUrl: upload.status === 'completed' ? `/api/uploads/${upload.id}/file` : null,
  }
}

async function readJsonBody(request) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (Buffer.byteLength(body, 'utf8') > maximumMetadataSize) {
      throw httpError('Request body is too large', 413)
    }
  }
  try {
    return JSON.parse(body)
  } catch {
    throw httpError('Request body must be valid JSON', 400)
  }
}

async function createUpload(request, response) {
  const details = await readJsonBody(request)
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    throw httpError('Upload details must be an object', 400)
  }
  if (typeof details.name !== 'string' || details.name.trim() === '') {
    throw httpError('File name is required', 400)
  }
  if (!Number.isSafeInteger(details.size) || details.size < 0) {
    throw httpError('File size must be a non-negative integer', 400)
  }

  const id = randomUUID()
  const upload = {
    id,
    name: safeFileName(details.name),
    size: details.size,
    type: typeof details.type === 'string' ? details.type.slice(0, 200) : '',
    receivedBytes: 0,
    status: 'uploading',
    createdAt: new Date().toISOString(),
    directory: path.join(uploadDirectory, id),
    finalPath: path.join(uploadDirectory, `${id}-${safeFileName(details.name)}`),
    busy: false,
  }

  await mkdir(upload.directory, { recursive: true })
  uploads.set(id, upload)
  sendJson(response, 201, { ...uploadSummary(upload), chunkSize })
}

async function receiveChunk(request, response, upload) {
  if (upload.status !== 'uploading') throw httpError('Upload is not accepting data', 409)
  if (upload.busy) throw httpError('A chunk is already being written for this upload', 409)

  const offset = Number(request.headers['x-upload-offset'])
  if (!Number.isSafeInteger(offset) || offset !== upload.receivedBytes) {
    throw httpError(`Expected chunk offset ${upload.receivedBytes}`, 409)
  }
  if (offset >= upload.size) throw httpError('Upload has no remaining data', 409)

  upload.busy = true
  const expectedSize = Math.min(chunkSize, upload.size - offset)
  const temporaryChunkPath = path.join(upload.directory, `${offset}-${randomUUID()}.tmp`)
  try {
    await pipeline(request, createWriteStream(temporaryChunkPath, { flags: 'wx' }))
    const chunkStats = await stat(temporaryChunkPath)
    if (chunkStats.size !== expectedSize) {
      throw httpError(`Expected a ${expectedSize}-byte chunk`, 400)
    }

    const finalChunkPath = path.join(upload.directory, `${offset}.chunk`)
    await rename(temporaryChunkPath, finalChunkPath)
    upload.receivedBytes += chunkStats.size
    sendJson(response, 200, uploadSummary(upload))
  } finally {
    upload.busy = false
    await rm(temporaryChunkPath, { force: true })
  }
}

async function completeUpload(response, upload) {
  if (upload.busy) throw httpError('Wait for the current chunk to finish', 409)
  if (upload.status === 'completed') {
    sendJson(response, 200, uploadSummary(upload))
    return
  }
  if (upload.receivedBytes !== upload.size) {
    throw httpError(`Upload is incomplete: ${upload.receivedBytes} of ${upload.size} bytes received`, 409)
  }

  upload.busy = true
  const assemblingPath = path.join(uploadDirectory, `${upload.id}.assembling`)
  try {
    if (upload.size === 0) {
      await writeFile(assemblingPath, '')
    } else {
      let firstChunk = true
      for (let offset = 0; offset < upload.size; offset += chunkSize) {
        const chunkPath = path.join(upload.directory, `${offset}.chunk`)
        await pipeline(
          createReadStream(chunkPath),
          createWriteStream(assemblingPath, { flags: firstChunk ? 'w' : 'a' }),
        )
        firstChunk = false
      }
    }

    await rename(assemblingPath, upload.finalPath)
    await rm(upload.directory, { recursive: true, force: true })
    upload.status = 'completed'
    sendJson(response, 200, uploadSummary(upload))
    console.log(`[Upload] Completed ${upload.name} (${upload.size} bytes)`)
  } finally {
    upload.busy = false
    await rm(assemblingPath, { force: true })
  }
}

async function deleteUpload(response, upload) {
  if (upload.busy) throw httpError('Wait for the current operation to finish', 409)
  await rm(upload.directory, { recursive: true, force: true })
  if (upload.status === 'completed') {
    await rm(upload.finalPath, { force: true })
  }
  uploads.delete(upload.id)
  sendJson(response, 200, { id: upload.id, deleted: true })
}

async function sendDownload(response, upload) {
  if (upload.status !== 'completed') throw httpError('Upload is not complete', 409)
  response.writeHead(200, {
    'Content-Type': upload.type || 'application/octet-stream',
    'Content-Length': upload.size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(upload.name)}`,
  })
  await pipeline(createReadStream(upload.finalPath), response)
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

    if (pathname === '/api/uploads' && request.method === 'GET') {
      sendJson(response, 200, [...uploads.values()].map(uploadSummary))
      return
    }
    if (pathname === '/api/uploads' && request.method === 'POST') {
      await createUpload(request, response)
      return
    }

    const fileMatch = pathname.match(/^\/api\/uploads\/([0-9a-f-]+)\/file$/i)
    if (fileMatch && request.method === 'GET') {
      const upload = uploads.get(fileMatch[1])
      if (!upload) throw httpError('Upload not found', 404)
      await sendDownload(response, upload)
      return
    }

    const chunkMatch = pathname.match(/^\/api\/uploads\/([0-9a-f-]+)\/chunks$/i)
    if (chunkMatch && request.method === 'PUT') {
      const upload = uploads.get(chunkMatch[1])
      if (!upload) throw httpError('Upload not found', 404)
      await receiveChunk(request, response, upload)
      return
    }

    const uploadMatch = pathname.match(/^\/api\/uploads\/([0-9a-f-]+)$/i)
    if (uploadMatch) {
      const upload = uploads.get(uploadMatch[1])
      if (!upload) throw httpError('Upload not found', 404)
      if (request.method === 'GET') {
        sendJson(response, 200, { ...uploadSummary(upload), chunkSize })
        return
      }
      if (request.method === 'POST') {
        await completeUpload(response, upload)
        return
      }
      if (request.method === 'DELETE') {
        await deleteUpload(response, upload)
        return
      }
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Upload server error' : error.message,
    })
  }
}

export function createUploadServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startUploadServer() {
  const port = Number(process.env.PORT ?? 3004)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createUploadServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`File upload dashboard listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(uploadDirectory, { recursive: true })
  startUploadServer()
}

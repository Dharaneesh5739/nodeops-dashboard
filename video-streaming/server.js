import { createServer } from 'node:http'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readFile, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const videoDirectory = path.resolve(directory, '..', 'data', 'videos')
const supportedTypes = new Map([
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.ogg', 'video/ogg'],
  ['.ogv', 'video/ogg'],
  ['.mov', 'video/quicktime'],
])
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

function getSafeFileName(fileName) {
  const safeName = path.basename(fileName.replace(/\\/g, '/'))
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
  if (!safeName || safeName === '.' || safeName === '..' || safeName.includes('\0')) {
    throw httpError('A valid video file name is required', 400)
  }
  if (!supportedTypes.has(path.extname(safeName).toLowerCase())) {
    throw httpError('Supported formats are MP4, M4V, WebM, OGG, OGV, and MOV', 415)
  }
  return safeName
}

async function listVideos() {
  await mkdir(videoDirectory, { recursive: true })
  const entries = await readdir(videoDirectory, { withFileTypes: true })
  const videos = []
  for (const entry of entries) {
    if (!entry.isFile() || !supportedTypes.has(path.extname(entry.name).toLowerCase())) continue
    const filePath = path.join(videoDirectory, entry.name)
    const fileInfo = await stat(filePath)
    videos.push({
      fileName: entry.name,
      size: fileInfo.size,
      type: supportedTypes.get(path.extname(entry.name).toLowerCase()),
      url: `/media/${encodeURIComponent(entry.name)}`,
      modifiedAt: fileInfo.mtime.toISOString(),
    })
  }
  return videos.sort((left, right) => left.fileName.localeCompare(right.fileName))
}

async function uploadVideo(request, response, url) {
  const fileName = getSafeFileName(url.searchParams.get('name') ?? '')
  const filePath = path.join(videoDirectory, fileName)
  await mkdir(videoDirectory, { recursive: true })

  let fileCreated = false
  try {
    const fileHandle = await open(filePath, 'wx')
    fileCreated = true
    await fileHandle.close()
    await pipeline(request, createWriteStream(filePath, { flags: 'w' }))
  } catch (error) {
    if (fileCreated) await unlink(filePath)
    if (error.code === 'EEXIST') throw httpError('A video with that name already exists', 409)
    throw error
  }

  const fileInfo = await stat(filePath)
  sendJson(response, 201, {
    fileName,
    size: fileInfo.size,
    type: supportedTypes.get(path.extname(fileName).toLowerCase()),
    url: `/media/${encodeURIComponent(fileName)}`,
  })
}

function parseByteRange(rangeHeader, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader)
  if (!match || fileSize === 0) return null

  let start
  let end
  if (match[1] === '') {
    const suffixLength = Number(match[2])
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null
    start = Math.max(fileSize - suffixLength, 0)
    end = fileSize - 1
  } else {
    start = Number(match[1])
    end = match[2] === '' ? fileSize - 1 : Number(match[2])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= fileSize) {
      return null
    }
    end = Math.min(end, fileSize - 1)
  }

  return { start, end }
}

async function streamVideo(request, response, encodedFileName) {
  let fileName
  try {
    fileName = decodeURIComponent(encodedFileName)
  } catch {
    throw httpError('Invalid video file name', 400)
  }
  if (path.basename(fileName) !== fileName) throw httpError('Invalid video file name', 400)
  getSafeFileName(fileName)

  const filePath = path.join(videoDirectory, fileName)
  let fileInfo
  try {
    fileInfo = await stat(filePath)
  } catch (error) {
    if (error.code === 'ENOENT') throw httpError('Video not found', 404)
    throw error
  }
  if (!fileInfo.isFile()) throw httpError('Video not found', 404)

  const contentType = supportedTypes.get(path.extname(fileName).toLowerCase())
  const rangeHeader = request.headers.range
  const range = rangeHeader ? parseByteRange(rangeHeader, fileInfo.size) : null
  if (rangeHeader && !range) {
    response.writeHead(416, {
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes */${fileInfo.size}`,
    })
    response.end()
    return
  }

  const start = range ? range.start : 0
  const end = range ? range.end : fileInfo.size - 1
  const headers = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
    'Content-Length': range ? end - start + 1 : fileInfo.size,
    'Content-Type': contentType,
  }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${fileInfo.size}`

  response.writeHead(range ? 206 : 200, headers)
  if (request.method === 'HEAD' || fileInfo.size === 0) {
    response.end()
    return
  }

  console.log(`[Stream] ${fileName}: bytes ${start}-${end} of ${fileInfo.size}`)
  await pipeline(createReadStream(filePath, { start, end }), response)
}

async function handleRequest(request, response) {
  try {
    const url = new URL(request.url, 'http://localhost')
    const pathname = url.pathname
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

    if (pathname === '/api/videos' && request.method === 'GET') {
      sendJson(response, 200, await listVideos())
      return
    }
    if (pathname === '/api/videos' && request.method === 'POST') {
      await uploadVideo(request, response, url)
      return
    }

    const mediaMatch = pathname.match(/^\/media\/(.+)$/)
    if (mediaMatch && ['GET', 'HEAD'].includes(request.method)) {
      await streamVideo(request, response, mediaMatch[1])
      return
    }

    const deleteMatch = pathname.match(/^\/api\/videos\/(.+)$/)
    if (deleteMatch && request.method === 'DELETE') {
      let fileName
      try {
        fileName = decodeURIComponent(deleteMatch[1])
      } catch {
        throw httpError('Invalid video file name', 400)
      }
      if (path.basename(fileName) !== fileName) throw httpError('Invalid video file name', 400)
      getSafeFileName(fileName)
      try {
        await unlink(path.join(videoDirectory, fileName))
      } catch (error) {
        if (error.code === 'ENOENT') throw httpError('Video not found', 404)
        throw error
      }
      sendJson(response, 200, { fileName, deleted: true })
      return
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Video server error' : error.message,
    })
  }
}

export function createVideoServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startVideoServer() {
  const port = Number(process.env.PORT ?? 3005)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createVideoServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`Video streaming app listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(videoDirectory, { recursive: true })
  startVideoServer()
}

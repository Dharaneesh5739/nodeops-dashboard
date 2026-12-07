import { createServer } from 'node:http'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, open, readFile, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const logDirectory = path.resolve(directory, '..', 'data', 'logs')
const supportedExtensions = new Set(['.log', '.txt', '.jsonl'])
const maximumPageSize = 200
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

function safeLogName(name) {
  const fileName = path.basename(name.replace(/\\/g, '/'))
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .trim()
  if (!fileName || fileName === '.' || fileName === '..') {
    throw httpError('A valid log file name is required', 400)
  }
  if (!supportedExtensions.has(path.extname(fileName).toLowerCase())) {
    throw httpError('Supported log formats are .log, .txt, and .jsonl', 415)
  }
  return fileName
}

async function listLogs() {
  await mkdir(logDirectory, { recursive: true })
  const entries = await readdir(logDirectory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (!entry.isFile() || !supportedExtensions.has(path.extname(entry.name).toLowerCase())) continue
    const filePath = path.join(logDirectory, entry.name)
    const details = await stat(filePath)
    files.push({ name: entry.name, size: details.size, modifiedAt: details.mtime.toISOString() })
  }
  return files.sort((left, right) => left.name.localeCompare(right.name))
}

async function uploadLog(request, response, url) {
  const fileName = safeLogName(url.searchParams.get('name') ?? '')
  const filePath = path.join(logDirectory, fileName)
  await mkdir(logDirectory, { recursive: true })

  let fileCreated = false
  try {
    const fileHandle = await open(filePath, 'wx')
    fileCreated = true
    await fileHandle.close()
    await pipeline(request, createWriteStream(filePath, { flags: 'w' }))
  } catch (error) {
    if (fileCreated) await unlink(filePath)
    if (error.code === 'EEXIST') throw httpError('A log file with that name already exists', 409)
    throw error
  }

  const details = await stat(filePath)
  sendJson(response, 201, { name: fileName, size: details.size })
}

function parseLogLine(raw, lineNumber) {
  const timestampMatch = /^\s*(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/.exec(raw)
  const levelMatch = /\b(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/i.exec(raw)
  let level = levelMatch ? levelMatch[1].toUpperCase() : 'OTHER'
  if (level === 'WARNING') level = 'WARN'
  return {
    lineNumber,
    timestamp: timestampMatch ? timestampMatch[1].trim() : '',
    level,
    message: raw,
  }
}

async function readLogPage(fileName, url) {
  const filePath = path.join(logDirectory, fileName)
  let fileDetails
  try {
    fileDetails = await lstat(filePath)
  } catch (error) {
    if (error.code === 'ENOENT') throw httpError('Log file not found', 404)
    throw error
  }
  if (!fileDetails.isFile()) throw httpError('Log file not found', 404)

  const requestedLimit = Number(url.searchParams.get('limit') ?? 50)
  const requestedOffset = Number(url.searchParams.get('offset') ?? 0)
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    throw httpError('Limit must be a positive integer', 400)
  }
  if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0) {
    throw httpError('Offset must be a non-negative integer', 400)
  }

  const limit = Math.min(requestedLimit, maximumPageSize)
  const offset = requestedOffset
  const search = (url.searchParams.get('search') ?? '').trim().slice(0, 200).toLowerCase()
  const requestedLevel = (url.searchParams.get('level') ?? 'ALL').toUpperCase()
  const allowedLevels = new Set(['ALL', 'TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL', 'OTHER'])
  if (!allowedLevels.has(requestedLevel)) throw httpError('Unsupported log level filter', 400)

  const records = []
  const input = createReadStream(filePath, { encoding: 'utf8' })
  const lines = createInterface({ input, crlfDelay: Infinity })
  let lineNumber = 0
  let matchingRecordsSkipped = 0
  let hasMore = false
  try {
    for await (const raw of lines) {
      lineNumber += 1
      const record = parseLogLine(raw, lineNumber)
      if (requestedLevel !== 'ALL' && record.level !== requestedLevel) continue
      if (search && !record.message.toLowerCase().includes(search)) continue
      if (matchingRecordsSkipped < offset) {
        matchingRecordsSkipped += 1
        continue
      }
      if (records.length === limit) {
        hasMore = true
        break
      }
      records.push(record)
    }
  } finally {
    lines.close()
    if (!input.destroyed) input.destroy()
  }

  return {
    file: fileName,
    records,
    limit,
    offset,
    nextOffset: offset + records.length,
    hasMore,
    linesScanned: lineNumber,
    fileSize: fileDetails.size,
  }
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

    if (pathname === '/api/logs' && request.method === 'GET') {
      sendJson(response, 200, await listLogs())
      return
    }
    if (pathname === '/api/logs' && request.method === 'POST') {
      await uploadLog(request, response, url)
      return
    }

    const recordsMatch = pathname.match(/^\/api\/logs\/([^/]+)\/records$/)
    if (recordsMatch && request.method === 'GET') {
      let fileName
      try {
        fileName = decodeURIComponent(recordsMatch[1])
      } catch {
        throw httpError('Invalid log file name', 400)
      }
      if (path.basename(fileName) !== fileName) throw httpError('Invalid log file name', 400)
      safeLogName(fileName)
      sendJson(response, 200, await readLogPage(fileName, url))
      return
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Log processing server error' : error.message,
    })
  }
}

export function createLogServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startLogServer() {
  const port = Number(process.env.PORT ?? 3006)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createLogServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`Log processing dashboard listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(logDirectory, { recursive: true })
  startLogServer()
}

import { createServer } from 'node:http'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const dataDirectory = path.resolve(directory, '..', 'data', 'chunk-processing')
const jobsDirectory = path.join(dataDirectory, 'jobs')
const outputDirectory = path.join(dataDirectory, 'reassembled')
const defaultChunkSize = 1024 * 1024
const allowedChunkSizes = new Set([64 * 1024, 256 * 1024, defaultChunkSize])
const maximumFileSize = 2 * 1024 * 1024 * 1024
const maximumMetadataSize = 64 * 1024
const jobs = new Map()
const demoJobId = '00000000-0000-4000-8000-000000000002'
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
  const name = path.basename(value.replace(/\\/g, '/'))
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0)
      return /[<>:"|?*]/.test(character) || code < 32 || code === 127 ? '_' : character
    })
    .join('')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 160)
  if (!name || name === '.' || name === '..') throw httpError('The file name is not valid', 400)
  return name
}

function createJob(id, name, size, chunkSize) {
  const directoryPath = path.join(jobsDirectory, id)
  return {
    id,
    name,
    size,
    chunkSize,
    totalChunks: Math.ceil(size / chunkSize),
    uploadedChunks: 0,
    uploadedBytes: 0,
    status: 'uploading',
    error: null,
    sha256: null,
    uploadHash: createHash('sha256'),
    directoryPath,
    outputPath: path.join(outputDirectory, `${id}-${name}`),
    busy: false,
    createdAt: new Date().toISOString(),
  }
}

function jobSummary(job) {
  const progress = job.status === 'completed'
    ? 100
    : job.size === 0
      ? 0
      : Math.min(99, Math.floor((job.uploadedBytes / job.size) * 100))
  return {
    id: job.id,
    name: job.name,
    size: job.size,
    chunkSize: job.chunkSize,
    totalChunks: job.totalChunks,
    uploadedChunks: job.uploadedChunks,
    uploadedBytes: job.uploadedBytes,
    progress,
    status: job.status,
    error: job.error,
    sha256: job.sha256,
    createdAt: job.createdAt,
    downloadUrl: job.status === 'completed' ? `/api/jobs/${job.id}/file` : null,
  }
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumMetadataSize) throw httpError('Request body is too large', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } catch {
    throw httpError('Request body must be valid JSON', 400)
  }
}

async function readBufferBody(request, maximumSize) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumSize) throw httpError('Chunk is larger than the configured chunk size', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

async function createJobRequest(request, response) {
  const details = await readJsonBody(request)
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    throw httpError('File details must be an object', 400)
  }
  const name = safeFileName(details.name)
  if (!Number.isSafeInteger(details.size) || details.size < 0 || details.size > maximumFileSize) {
    throw httpError('File size must be between 0 and 2 GB', 400)
  }
  const chunkSize = details.chunkSize ?? defaultChunkSize
  if (!allowedChunkSizes.has(chunkSize)) {
    throw httpError('Chunk size must be 64 KB, 256 KB, or 1 MB', 400)
  }

  const job = createJob(randomUUID(), name, details.size, chunkSize)
  await mkdir(job.directoryPath, { recursive: true })
  jobs.set(job.id, job)
  sendJson(response, 201, jobSummary(job))
}

async function receiveChunk(request, response, job, index) {
  if (job.busy) throw httpError('Another chunk operation is in progress', 409)
  if (job.status !== 'uploading') throw httpError('This job is no longer accepting chunks', 409)
  if (!Number.isSafeInteger(index) || index !== job.uploadedChunks || index >= job.totalChunks) {
    throw httpError(`Expected chunk index ${job.uploadedChunks}`, 409)
  }

  const expectedSize = Math.min(job.chunkSize, job.size - job.uploadedBytes)
  job.busy = true
  try {
    const buffer = await readBufferBody(request, job.chunkSize)
    if (buffer.length !== expectedSize) {
      throw httpError(`Chunk ${index} must contain ${expectedSize} bytes`, 400)
    }
    const chunkPath = path.join(job.directoryPath, `${index}.chunk`)
    await writeFile(chunkPath, buffer, { flag: 'wx' })
    job.uploadHash.update(buffer)
    job.uploadedBytes += buffer.length
    job.uploadedChunks += 1
    sendJson(response, 200, jobSummary(job))
  } finally {
    job.busy = false
  }
}

async function reassembleJob(job) {
  const temporaryPath = `${job.outputPath}.${randomUUID()}.tmp`
  const assembledHash = createHash('sha256')
  try {
    if (job.totalChunks === 0) {
      await writeFile(temporaryPath, Buffer.alloc(0), { flag: 'wx' })
    } else {
      for (let index = 0; index < job.totalChunks; index += 1) {
        const chunkPath = path.join(job.directoryPath, `${index}.chunk`)
        const hashChunk = new Transform({
          transform(chunk, encoding, callback) {
            assembledHash.update(chunk)
            callback(null, chunk)
          },
        })
        await pipeline(
          createReadStream(chunkPath),
          hashChunk,
          createWriteStream(temporaryPath, { flags: index === 0 ? 'wx' : 'a' }),
        )
      }
    }

    const outputStats = await stat(temporaryPath)
    const receivedDigest = job.uploadHash.digest('hex')
    const assembledDigest = assembledHash.digest('hex')
    if (outputStats.size !== job.size || receivedDigest !== assembledDigest) {
      throw httpError('Reassembled file did not match the uploaded chunks', 500)
    }
    await rename(temporaryPath, job.outputPath)
    job.sha256 = assembledDigest
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

async function completeJob(response, job) {
  if (job.busy) throw httpError('Wait for the current chunk to finish', 409)
  if (job.status === 'completed') {
    sendJson(response, 200, jobSummary(job))
    return
  }
  if (job.status !== 'uploading') throw httpError('This job cannot be completed', 409)
  if (job.uploadedBytes !== job.size || job.uploadedChunks !== job.totalChunks) {
    throw httpError(`Upload is incomplete: ${job.uploadedBytes} of ${job.size} bytes received`, 409)
  }

  job.busy = true
  job.status = 'reassembling'
  try {
    await reassembleJob(job)
    job.status = 'completed'
    sendJson(response, 200, jobSummary(job))
    console.log(`[Chunks] Reassembled ${job.name} from ${job.totalChunks} Buffer chunks`)
  } catch (error) {
    job.status = 'failed'
    job.error = error.statusCode ? error.message : 'The chunks could not be reassembled.'
    throw error
  } finally {
    job.busy = false
  }
}

async function sendDownload(response, job) {
  if (job.status !== 'completed') throw httpError('The file has not been reassembled yet', 409)
  const fileStats = await stat(job.outputPath)
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': fileStats.size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(job.name)}`,
  })
  await pipeline(createReadStream(job.outputPath), response)
}

async function deleteJob(response, job) {
  if (job.busy) throw httpError('Wait for processing to finish before deleting this job', 409)
  await rm(job.directoryPath, { recursive: true, force: true })
  await rm(job.outputPath, { force: true })
  jobs.delete(job.id)
  sendJson(response, 200, { id: job.id, deleted: true })
}

async function createDemoJob() {
  if (jobs.has(demoJobId)) return
  const source = Buffer.from(
    'A Buffer chunk is a view into binary data. Chunks are sent in order, written to disk, and reassembled byte for byte.\\n'.repeat(2100),
    'utf8',
  )
  const chunkSize = 64 * 1024
  const job = createJob(demoJobId, 'sample-chunks.txt', source.length, chunkSize)
  await rm(job.directoryPath, { recursive: true, force: true })
  await rm(job.outputPath, { force: true })
  await mkdir(job.directoryPath, { recursive: true })
  for (let offset = 0; offset < source.length; offset += chunkSize) {
    const chunk = source.subarray(offset, Math.min(offset + chunkSize, source.length))
    await writeFile(path.join(job.directoryPath, `${job.uploadedChunks}.chunk`), chunk, { flag: 'wx' })
    job.uploadHash.update(chunk)
    job.uploadedBytes += chunk.length
    job.uploadedChunks += 1
  }
  job.status = 'reassembling'
  await reassembleJob(job)
  job.status = 'completed'
  jobs.set(job.id, job)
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

    if (pathname === '/api/jobs' && request.method === 'GET') {
      const jobList = [...jobs.values()]
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map(jobSummary)
      sendJson(response, 200, { jobs: jobList })
      return
    }
    if (pathname === '/api/jobs' && request.method === 'POST') {
      await createJobRequest(request, response)
      return
    }

    const chunkMatch = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})\/chunks\/(\d+)$/i)
    if (chunkMatch && request.method === 'PUT') {
      const job = jobs.get(chunkMatch[1])
      if (!job) throw httpError('Job not found', 404)
      await receiveChunk(request, response, job, Number(chunkMatch[2]))
      return
    }

    const fileMatch = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})\/file$/i)
    if (fileMatch && request.method === 'GET') {
      const job = jobs.get(fileMatch[1])
      if (!job) throw httpError('Job not found', 404)
      await sendDownload(response, job)
      return
    }

    const jobMatch = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})(?:\/(complete))?$/i)
    if (jobMatch) {
      const job = jobs.get(jobMatch[1])
      if (!job) throw httpError('Job not found', 404)
      if (request.method === 'GET' && !jobMatch[2]) {
        sendJson(response, 200, jobSummary(job))
        return
      }
      if (request.method === 'POST' && jobMatch[2] === 'complete') {
        await completeJob(response, job)
        return
      }
      if (request.method === 'DELETE' && !jobMatch[2]) {
        await deleteJob(response, job)
        return
      }
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : error.code === 'ENOENT' ? 404 : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Chunk processing server error' : statusCode === 404 ? 'Job not found' : error.message,
    })
  }
}

export function createChunkProcessingServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startChunkProcessingServer() {
  const port = Number(process.env.PORT ?? 3010)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createChunkProcessingServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`File chunk processing dashboard listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await Promise.all([
    mkdir(jobsDirectory, { recursive: true }),
    mkdir(outputDirectory, { recursive: true }),
  ])
  await createDemoJob()
  startChunkProcessingServer()
}

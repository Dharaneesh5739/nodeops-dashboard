import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { hostname, platform, release, totalmem, freemem } from 'node:os'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const logFile = path.join(root, 'data', 'logs', 'sample-app.log')
const port = Number(process.env.OPS_PORT ?? 3011)
const encryptionKey = randomBytes(32)
const activity = []
let streamedBytes = 0

function logActivity(message, kind = 'info') {
  activity.unshift({ id: randomBytes(5).toString('hex'), message, kind, at: new Date().toISOString() })
  activity.splice(30)
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

function httpError(message, status = 400) {
  const error = new Error(message)
  error.statusCode = status
  return error
}

async function readJson(request) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (Buffer.byteLength(body) > 1024 * 1024) throw httpError('Request body exceeds 1 MiB', 413)
  }
  try {
    return JSON.parse(body || '{}')
  } catch {
    throw httpError('Request body must be valid JSON')
  }
}

function requireText(value, label = 'text') {
  if (typeof value !== 'string' || value.length > 100_000) {
    throw httpError(`${label} must be a string no longer than 100,000 characters`)
  }
  return value
}

function createDigest(text) {
  return createHash('sha256').update(text).digest('hex')
}

const tasks = [
  {
    id: 'heartbeat',
    name: 'Runtime heartbeat',
    description: 'Refresh process health and memory metrics',
    intervalMs: 30_000,
    enabled: true,
    run: async () => ({ pid: process.pid, memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024) }),
  },
  {
    id: 'log-integrity',
    name: 'Log integrity scan',
    description: 'Stream the sample log and calculate its SHA-256 digest',
    intervalMs: 60_000,
    enabled: true,
    run: async () => {
      await access(logFile)
      const digest = createHash('sha256')
      let bytes = 0
      await pipeline(createReadStream(logFile), new Transform({
        transform(chunk, encoding, callback) {
          bytes += chunk.length
          digest.update(chunk)
          callback(null, chunk)
        },
      }), new Transform({ transform(chunk, encoding, callback) { callback() } }))
      return { bytes, sha256: digest.digest('hex') }
    },
  },
  {
    id: 'local-dns',
    name: 'Local DNS check',
    description: 'Resolve localhost through the system DNS resolver',
    intervalMs: 120_000,
    enabled: true,
    run: async () => ({ addresses: (await lookup('localhost', { all: true })).map(({ address, family }) => ({ address, family })) }),
  },
]

async function runTask(task) {
  if (task.running) throw httpError('This task is already running', 409)
  task.running = true
  task.status = 'running'
  task.lastStartedAt = new Date().toISOString()
  try {
    task.lastResult = await task.run()
    task.lastError = ''
    task.lastStatus = 'success'
    logActivity(`${task.name} completed`, 'success')
    return task.lastResult
  } catch (error) {
    task.lastError = error.message
    task.lastStatus = 'error'
    logActivity(`${task.name} failed: ${error.message}`, 'error')
    throw error
  } finally {
    task.running = false
    task.status = task.enabled ? 'scheduled' : 'paused'
    task.lastRunAt = new Date().toISOString()
    task.nextRunAt = task.enabled ? new Date(Date.now() + task.intervalMs).toISOString() : null
  }
}

for (const task of tasks) {
  task.status = 'scheduled'
  task.lastStatus = 'idle'
  task.lastResult = null
  task.lastError = ''
  task.lastRunAt = null
  task.nextRunAt = new Date(Date.now() + task.intervalMs).toISOString()
  task.timer = setInterval(() => {
    if (task.enabled && !task.running) runTask(task).catch(() => {})
  }, task.intervalMs)
  task.timer.unref()
}

function publicTask(task) {
  const { timer: _timer, run: _run, ...value } = task
  return value
}

async function streamLog(response) {
  await access(logFile)
  const fileStats = await stat(logFile)
  const digest = createHash('sha256')
  let bytes = 0
  const counter = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length
      digest.update(chunk)
      callback(null, chunk)
    },
  })
  response.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': fileStats.size,
    'Cache-Control': 'no-store',
    'X-Stream-Source': 'node:fs.createReadStream',
  })
  await pipeline(createReadStream(logFile), counter, response)
  streamedBytes += bytes
  const sha256 = digest.digest('hex')
  logActivity(`Streamed ${bytes.toLocaleString()} bytes from sample-app.log`, 'success')
  return { bytes, sha256 }
}

async function runAssertions() {
  const checks = []
  async function check(name, run) {
    try {
      await run()
      checks.push({ name, status: 'passed' })
    } catch (error) {
      checks.push({ name, status: 'failed', message: error.message })
    }
  }
  await check('Buffer text round-trip', () => {
    const source = Buffer.from('node operations', 'utf8')
    assert.equal(Buffer.from(source.toString('base64'), 'base64').toString('utf8'), 'node operations')
  })
  await check('AES-256-GCM encrypt/decrypt', () => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
    const encrypted = Buffer.concat([cipher.update('assertion payload', 'utf8'), cipher.final()])
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv)
    decipher.setAuthTag(cipher.getAuthTag())
    assert.equal(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'), 'assertion payload')
  })
  await check('SHA-256 digest is deterministic', () => {
    assert.equal(createDigest('verify me'), createDigest('verify me'))
    assert.notEqual(createDigest('verify me'), createDigest('do not verify me'))
  })
  await check('Sample log is readable', async () => {
    await access(logFile)
    assert.ok((await stat(logFile)).size > 0)
  })
  await check('Local DNS resolves', async () => {
    const result = await lookup('localhost', { all: true })
    assert.ok(result.length > 0)
  })
  logActivity(`Assertions completed: ${checks.filter((item) => item.status === 'passed').length}/${checks.length} passed`, checks.every((item) => item.status === 'passed') ? 'success' : 'error')
  return { passed: checks.filter((item) => item.status === 'passed').length, total: checks.length, checks, ranAt: new Date().toISOString() }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`)
  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(response, 200, { status: 'online', uptimeSeconds: Math.floor(process.uptime()), node: process.version })
    }
    if (request.method === 'GET' && url.pathname === '/api/overview') {
      const details = await stat(logFile)
      return sendJson(response, 200, {
        system: { hostname: hostname(), platform: `${platform()} ${release()}`, node: process.version, pid: process.pid, uptimeSeconds: Math.floor(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024), freeMemoryMB: Math.round(freemem() / 1024 / 1024), totalMemoryMB: Math.round(totalmem() / 1024 / 1024) },
        metrics: { activeTasks: tasks.filter((task) => task.enabled).length, totalTasks: tasks.length, logBytes: details.size, streamedBytes, activityCount: activity.length },
        tasks: tasks.map(publicTask),
        activity: activity.slice(0, 8),
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/jobs') return sendJson(response, 200, tasks.map(publicTask))
    if (request.method === 'GET' && url.pathname === '/api/activity') return sendJson(response, 200, activity)
    if (request.method === 'GET' && url.pathname === '/api/assertions') return sendJson(response, 200, await runAssertions())
    if (request.method === 'GET' && url.pathname === '/api/stream') {
      if ((url.searchParams.get('file') ?? 'sample-app.log') !== 'sample-app.log') throw httpError('Only the sample-app.log fixture is available', 404)
      await streamLog(response)
      return
    }
    const taskMatch = /^\/api\/jobs\/([a-z-]+)\/(run|toggle)$/.exec(url.pathname)
    if (request.method === 'POST' && taskMatch) {
      const task = tasks.find((item) => item.id === taskMatch[1])
      if (!task) throw httpError('Scheduled task not found', 404)
      if (taskMatch[2] === 'toggle') {
        task.enabled = !task.enabled
        task.status = task.enabled ? 'scheduled' : 'paused'
        task.nextRunAt = task.enabled ? new Date(Date.now() + task.intervalMs).toISOString() : null
        logActivity(`${task.name} ${task.enabled ? 'resumed' : 'paused'}`)
        return sendJson(response, 200, publicTask(task))
      }
      const result = await runTask(task)
      return sendJson(response, 200, { task: publicTask(task), result })
    }
    if (request.method === 'POST' && url.pathname === '/api/buffer') {
      const { text } = await readJson(request)
      const buffer = Buffer.from(requireText(text), 'utf8')
      const result = { byteLength: buffer.length, characterLength: text.length, hex: buffer.toString('hex'), base64: buffer.toString('base64'), roundTrip: Buffer.from(buffer.toString('base64'), 'base64').toString('utf8') }
      logActivity(`Processed ${buffer.length} bytes with Buffer`, 'success')
      return sendJson(response, 200, result)
    }
    if (request.method === 'POST' && url.pathname === '/api/crypto/encrypt') {
      const { text } = await readJson(request)
      const plainText = requireText(text)
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
      const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      const authTag = cipher.getAuthTag()
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv)
      decipher.setAuthTag(authTag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
      logActivity('Encrypted and authenticated a payload with AES-256-GCM', 'success')
      return sendJson(response, 200, { algorithm: 'AES-256-GCM', ciphertext: encrypted.toString('base64'), iv: iv.toString('hex'), authTag: authTag.toString('hex'), keyFingerprint: createDigest(encryptionKey.toString('hex')).slice(0, 16), decrypted, verified: decrypted === plainText })
    }
    if (request.method === 'POST' && url.pathname === '/api/hash') {
      const { text, expectedHash } = await readJson(request)
      const digest = createDigest(requireText(text))
      let matches = null
      if (expectedHash !== undefined && expectedHash !== '') {
        if (typeof expectedHash !== 'string' || !/^[a-f\d]{64}$/i.test(expectedHash)) throw httpError('Expected SHA-256 must be 64 hexadecimal characters')
        matches = timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(expectedHash, 'hex'))
      }
      logActivity(`Generated SHA-256 digest${matches === null ? '' : matches ? ' and verified a match' : '; expected hash did not match'}`, matches === false ? 'error' : 'success')
      return sendJson(response, 200, { algorithm: 'SHA-256', digest, matches })
    }
    if (request.method === 'POST' && url.pathname === '/api/dns') {
      const { hostname: requestedHost } = await readJson(request)
      const host = requireText(requestedHost, 'hostname').trim()
      if (!host || host.length > 253 || /[\s/\\]/.test(host)) throw httpError('Enter a valid hostname')
      const addresses = await lookup(host, { all: true, verbatim: true })
      logActivity(`Resolved ${host} to ${addresses.length} address${addresses.length === 1 ? '' : 'es'}`, 'success')
      return sendJson(response, 200, { hostname: host, addresses })
    }
    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.headersSent) {
      response.destroy(error)
      return
    }
    if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
      logActivity(`DNS lookup failed: ${error.hostname ?? 'hostname unavailable'}`, 'error')
      return sendJson(response, 422, { error: 'Hostname could not be resolved' })
    }
    if (!error.statusCode) console.error('[ops-api] Unexpected request failure:', error)
    sendJson(response, error.statusCode ?? 500, { error: error.statusCode ? error.message : 'An internal operations error occurred' })
  }
})

server.listen(port, '127.0.0.1', () => {
  logActivity('Operations service started')
  console.log(`Node.js Operations API listening at http://127.0.0.1:${port}`)
})

function shutdown() {
  for (const task of tasks) clearInterval(task.timer)
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

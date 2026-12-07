import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import employeeStoreModule from './employee-store.cjs'

const { createEmployeeStore } = employeeStoreModule
const maximumBodySize = 1024 * 1024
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

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = ''
    let tooLarge = false
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      if (tooLarge) return
      body += chunk
      if (Buffer.byteLength(body, 'utf8') > maximumBodySize) {
        tooLarge = true
        reject(httpError('Request body exceeds the 1 MB limit', 413))
      }
    })
    request.on('end', () => {
      if (tooLarge) return
      if (body.trim() === '') {
        reject(httpError('Request body must contain JSON', 400))
        return
      }
      try {
        resolve(JSON.parse(body))
      } catch {
        reject(httpError('Request body must be valid JSON', 400))
      }
    })
    request.on('error', reject)
  })
}

function methodNotAllowed(response, allowedMethods) {
  response.setHeader('Allow', allowedMethods.join(', '))
  sendJson(response, 405, { error: 'Method not allowed' })
}

async function handleRequest(request, response, store) {
  try {
    const url = new URL(request.url, 'http://localhost')
    const pathname = url.pathname

    const staticPage = staticPages.get(pathname)
    if (staticPage) {
      if (request.method !== 'GET') {
        methodNotAllowed(response, ['GET'])
        return
      }
      response.writeHead(200, {
        'Content-Type': staticPage.type,
        'Cache-Control': 'no-cache',
      })
      response.end(await readFile(staticPage.file))
      return
    }

    if (pathname === '/api/system') {
      if (request.method !== 'GET') {
        methodNotAllowed(response, ['GET'])
        return
      }
      sendJson(response, 200, {
        hostname: os.hostname(),
        platform: os.platform(),
        architecture: os.arch(),
        release: os.release(),
      })
      return
    }

    if (pathname === '/api/employees') {
      if (request.method === 'GET') {
        sendJson(response, 200, await store.listEmployees())
        return
      }
      if (request.method === 'POST') {
        sendJson(response, 201, await store.addEmployee(await readJsonBody(request)))
        return
      }
      methodNotAllowed(response, ['GET', 'POST'])
      return
    }

    const employeeMatch = pathname.match(/^\/api\/employees\/(\d+)$/)
    if (employeeMatch) {
      const employeeId = Number(employeeMatch[1])
      if (request.method === 'GET') {
        const employee = await store.getEmployee(employeeId)
        if (!employee) {
          sendJson(response, 404, { error: 'Employee not found' })
          return
        }
        sendJson(response, 200, employee)
        return
      }
      if (request.method === 'PUT' || request.method === 'PATCH') {
        const employee = await store.updateEmployee(employeeId, await readJsonBody(request))
        if (!employee) {
          sendJson(response, 404, { error: 'Employee not found' })
          return
        }
        sendJson(response, 200, employee)
        return
      }
      if (request.method === 'DELETE') {
        const employee = await store.deleteEmployee(employeeId)
        if (!employee) {
          sendJson(response, 404, { error: 'Employee not found' })
          return
        }
        sendJson(response, 200, employee)
        return
      }
      methodNotAllowed(response, ['GET', 'PUT', 'PATCH', 'DELETE'])
      return
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    const statusCode = Number.isInteger(error.statusCode)
      ? error.statusCode
      : error instanceof TypeError
        ? 400
        : 500
    if (statusCode === 500) {
      console.error(error)
      sendJson(response, statusCode, { error: 'Internal server error' })
      return
    }
    sendJson(response, statusCode, { error: error.message })
  }
}

export function createEmployeeServer(store) {
  store.events.on('employeeRegistered', (employee) => {
    console.log(`[Activity] Registered ${employee.name} (ID: ${employee.id})`)
  })
  store.events.on('employeeUpdated', (employee) => {
    console.log(`[Activity] Updated ${employee.name} (ID: ${employee.id})`)
  })
  store.events.on('employeeDeleted', (employee) => {
    console.log(`[Activity] Deleted ${employee.name} (ID: ${employee.id})`)
  })

  return createServer((request, response) => {
    void handleRequest(request, response, store)
  })
}

export async function startEmployeeServer() {
  const store = createEmployeeStore()
  await store.initialize()

  const port = Number(process.env.PORT ?? 3003)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createEmployeeServer(store)
  server.listen(port, '127.0.0.1', () => {
    console.log(`Employee management API listening at http://localhost:${port}`)
    console.log('Routes: GET/POST /api/employees, GET/PUT/PATCH/DELETE /api/employees/:id')
    console.log('System info: GET /api/system')
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await startEmployeeServer()
}

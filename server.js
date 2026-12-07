import { createServer } from 'node:http'
import { getSystemInfo } from './system-info.js'
import { runV8ExecutionDemo } from './v8-execution.js'

const port = process.env.PORT ?? 3000

const students = [
  { id: 'S201', name: 'Maya Singh', course: 'Computer Science' },
  { id: 'S202', name: 'Ethan Brown', course: 'Applied Mathematics' },
]

const employees = [
  { id: 101, name: 'Olivia Chen', department: 'Engineering' },
  { id: 102, name: 'Noah Patel', department: 'Design' },
  { id: 103, name: 'Ava Martinez', department: 'Marketing' },
]

function runExecutionOrder() {
  const lines = ['1  synchronous code']
  return new Promise((resolve) => {
    Promise.resolve().then(() => {
      lines.push('2  promise callback (microtask)')
      setTimeout(() => {
        lines.push('3  timer callback')
        resolve(lines)
      }, 0)
    })
  })
}

const server = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')

  if (request.method === 'GET' && request.url === '/run-order') {
    const lines = await runExecutionOrder()
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(lines))
    return
  }

  if (request.method === 'GET' && request.url === '/system-info') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(getSystemInfo()))
    return
  }

  if (request.method === 'GET' && request.url === '/v8-execution') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(runV8ExecutionDemo()))
    return
  }

  if (request.method === 'GET' && request.url === '/students') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(students))
    return
  }

  if (request.method === 'GET' && request.url === '/employees') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(employees))
    return
  }

  if (request.method !== 'GET' || request.url !== '/') {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Not found')
    return
  }

  response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
  response.end(
    `Hello from Node.js!\n\n` +
      `Node received a ${request.method} request for ${request.url}.\n` +
      `Your JavaScript handler ran, then Node sent this response.`,
  )
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Node.js server listening at http://localhost:${port}`)
})

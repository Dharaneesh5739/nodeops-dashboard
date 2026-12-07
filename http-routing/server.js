import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const routeMessages = {
  '/': 'Home: Welcome to the Node.js routing demo.',
  '/about': 'About: This example routes requests by URL and HTTP method.',
  '/contact': 'Contact: Email us at hello@example.com.',
  '/services': 'Services: We offer web development and support.',
}

export function createRoutingServer() {
  return createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname
    const message = routeMessages[pathname]

    response.setHeader('Content-Type', 'text/plain; charset=utf-8')

    if (!message) {
      response.writeHead(404)
      response.end(`404 Not Found: ${pathname}`)
      return
    }

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      response.writeHead(405)
      response.end('405 Method Not Allowed: use GET for this route.')
      return
    }

    response.writeHead(200)
    response.end(message)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 3001)
  const server = createRoutingServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`HTTP routing server listening at http://localhost:${port}`)
    console.log('Routes: GET /, GET /about, GET /contact, GET /services')
  })
}

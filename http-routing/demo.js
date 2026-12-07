import { createRoutingServer } from './server.js'

const server = createRoutingServer()
const routesToCheck = [
  ['GET', '/'],
  ['GET', '/about'],
  ['GET', '/contact'],
  ['GET', '/services'],
  ['POST', '/about'],
  ['GET', '/missing'],
]

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})

const address = server.address()
if (!address || typeof address === 'string') {
  throw new Error('Could not determine the routing server port')
}

try {
  console.log('HTTP route responses:')
  for (const [method, pathname] of routesToCheck) {
    const response = await fetch(`http://127.0.0.1:${address.port}${pathname}`, { method })
    const body = await response.text()
    console.log(`${method} ${pathname} -> ${response.status}: ${body}`)
  }
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

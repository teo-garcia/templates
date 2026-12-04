import { createServer } from 'node:http'

// A backend stand-in that serves `/health` exactly as the backend monolith
// contract does: `ok` answers 200, `degraded` and `down` answer 503. Extra
// modes exercise client behavior the contract implies: `invalid` returns a
// body that breaks the health schema, and `pending` never answers.

export const MODES = ['ok', 'degraded', 'down', 'invalid', 'pending']

export const healthResponse = (mode) => {
  const timestamp = new Date().toISOString()

  switch (mode) {
    case 'ok':
      return { statusCode: 200, body: { status: 'ok', timestamp, version: 'conformance', checks: { database: 'up', redis: 'up' } } }
    case 'degraded':
      return { statusCode: 503, body: { status: 'degraded', timestamp, version: 'conformance', checks: { database: 'up', redis: 'down' } } }
    case 'down':
      return { statusCode: 503, body: { status: 'down', timestamp, version: 'conformance', checks: { database: 'down', redis: 'down' } } }
    case 'invalid':
      return { statusCode: 200, body: { status: 'healthy', checks: 'all good' } }
    default:
      throw new Error(`no immediate response for mode ${mode}`)
  }
}

export const startStub = ({ mode, port = 0, host = '127.0.0.1' }) => {
  if (!MODES.includes(mode)) throw new Error(`unknown stub mode ${mode}`)

  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://stub').pathname

    if (path !== '/health') {
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ success: false, message: 'Not Found', error: 'Not Found' }))
      return
    }

    if (mode === 'pending') return

    const { statusCode, body } = healthResponse(mode)
    response.writeHead(statusCode, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const address = server.address()
      resolve({
        port: address.port,
        url: `http://${host}:${address.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections()
            server.close(() => done())
          }),
      })
    })
  })
}

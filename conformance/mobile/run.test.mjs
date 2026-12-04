import assert from 'node:assert/strict'
import { chmod, mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { assertHealthPayload } from '../shared.mjs'
import { runMobileConformance, SCENARIOS } from './run.mjs'
import { healthResponse, startStub } from './stub-server.mjs'

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

// A stand-in for Maestro plus a client app: it reads the stub the same way a
// conforming app must, derives the status word, and compares it with STATE.
const fakeClient = (port, { broken = false } = {}) => `#!/usr/bin/env node
const env = Object.fromEntries(
  process.argv.flatMap((arg, i, all) => (all[i - 1] === '--env' ? [arg.split('=')] : []))
)
const statuses = new Set(['ok', 'degraded', 'down'])
const observe = async () => {
  try {
    const response = await fetch('http://127.0.0.1:${port}/health', { signal: AbortSignal.timeout(500) })
    const body = await response.json()
    if (!statuses.has(body.status) || typeof body.checks !== 'object') return 'UNREACHABLE'
    return body.status.toUpperCase()
  } catch (error) {
    return error.name === 'TimeoutError' ? 'CHECKING' : 'UNREACHABLE'
  }
}
observe().then((shown) => process.exit(${broken ? "'OK'" : 'shown'} === env.STATE ? 0 : 1))
`

const writeClient = async (port, options) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'mobile-conformance-'))
  const file = path.join(directory, 'maestro')
  await writeFile(file, fakeClient(port, options))
  await chmod(file, 0o755)
  return file
}

test('stub health responses follow the backend health contract', () => {
  for (const mode of ['ok', 'degraded', 'down']) {
    const { statusCode, body } = healthResponse(mode)
    assertHealthPayload(body)
    assert.equal(body.status, mode)
    assert.equal(statusCode, mode === 'ok' ? 200 : 503)
  }
})

test('invalid stub body breaks the health contract', () => {
  assert.throws(() => assertHealthPayload(healthResponse('invalid').body))
})

test('pending stub never answers', async () => {
  const stub = await startStub({ mode: 'pending' })
  try {
    await assert.rejects(
      fetch(`${stub.url}/health`, { signal: AbortSignal.timeout(300) }),
      { name: 'TimeoutError' }
    )
  } finally {
    await stub.close()
  }
})

test('every scenario passes for a conforming client', async () => {
  const port = await freePort()
  const maestro = await writeClient(port)
  await runMobileConformance({ appId: 'com.example.app', port, host: '127.0.0.1', maestro })
})

test('a client that always reports OK fails the other scenarios', async () => {
  const port = await freePort()
  const maestro = await writeClient(port, { broken: true })
  await assert.rejects(
    runMobileConformance({ appId: 'com.example.app', port, host: '127.0.0.1', maestro }),
    (error) => {
      const failed = SCENARIOS.filter(({ state }) => state !== 'OK').map(({ name }) => name)
      for (const name of failed) assert.match(error.message, new RegExp(name.replace(/[()]/g, '\\$&')))
      assert.doesNotMatch(error.message, /healthy backend/)
      return true
    }
  )
})

test('rejects an invalid app ID or port', async () => {
  await assert.rejects(runMobileConformance({ appId: 'not an id', port: 1 }), /app ID/)
  await assert.rejects(runMobileConformance({ appId: 'com.example.app', port: 0 }), /port/)
})

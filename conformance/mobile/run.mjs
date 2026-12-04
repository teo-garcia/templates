import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { startStub } from './stub-server.mjs'

// Mobile conformance: drives an installed app build with Maestro while a stub
// backend serves each health scenario. The app must be built with its API base
// URL pointing at the stub port (on an Android emulator, http://10.0.2.2:<port>)
// and must allow cleartext HTTP to that host in the conformance build.

export const SCENARIOS = [
  { name: 'pending health', mode: 'pending', state: 'CHECKING' },
  { name: 'healthy backend', mode: 'ok', state: 'OK' },
  { name: 'degraded backend (503)', mode: 'degraded', state: 'DEGRADED' },
  { name: 'down backend (503)', mode: 'down', state: 'DOWN' },
  { name: 'invalid health body', mode: 'invalid', state: 'UNREACHABLE' },
  { name: 'unreachable backend', mode: undefined, state: 'UNREACHABLE' },
]

const flow = fileURLToPath(new URL('./flows/health.yaml', import.meta.url))

const runMaestro = (maestro, env) =>
  new Promise((resolve, reject) => {
    const args = ['test', ...Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]), flow]
    const child = spawn(maestro, args, { stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code) => resolve(code))
  })

export const runMobileConformance = async ({
  appId,
  port,
  host = '0.0.0.0',
  maestro = 'maestro',
  scenarios = SCENARIOS,
}) => {
  assert.match(appId ?? '', /^[A-Za-z][\w.]*$/, 'app ID must be an application identifier')
  assert.ok(Number.isInteger(port) && port > 0, 'port must be the stub port the app was built against')

  const failures = []

  for (const scenario of scenarios) {
    const stub = scenario.mode ? await startStub({ mode: scenario.mode, port, host }) : undefined

    try {
      const code = await runMaestro(maestro, { APP_ID: appId, STATE: scenario.state })
      if (code === 0) {
        console.log(`✓ ${scenario.name} shows ${scenario.state}`)
      } else {
        failures.push(`${scenario.name}: expected accessible status ${scenario.state} (maestro exit ${code})`)
        console.log(`✗ ${scenario.name}`)
      }
    } finally {
      await stub?.close()
    }
  }

  if (failures.length > 0) throw new Error(`Mobile conformance failed:\n${failures.join('\n')}`)
}

const main = async () => {
  await runMobileConformance({
    appId: process.env.INPUT_APP_ID || process.argv[2],
    port: Number(process.env.INPUT_PORT || process.argv[3]),
    maestro: process.env.MAESTRO_BIN || 'maestro',
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

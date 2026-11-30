import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { disabledWorkflows, governedRepositories } from './workflows.mjs'

const governance = readFileSync(new URL('../../GOVERNANCE.md', import.meta.url), 'utf8')

test('reads Active and Paused repositories from GOVERNANCE.md', () => {
  const repos = governedRepositories(governance)
  assert.ok(repos.includes('next-template-fullstack'), 'Active web template')
  assert.ok(repos.includes('gin-template-monolith'), 'Active backend template')
  assert.ok(repos.includes('vitest-config-shared'), 'Active shared config')
  assert.ok(repos.includes('nest-template-microservice'), 'Paused microservice')
  assert.ok(!repos.includes('helm-template-baseline'), 'Incubating repositories are exempt')
  assert.ok(!repos.some((repo) => repo.startsWith('archived')), 'Archived repositories are exempt')
})

test('reports a workflow that GitHub disabled for inactivity', () => {
  const report = disabledWorkflows({
    'next-template-fullstack': [{ name: 'CI', state: 'active' }],
    'nest-template-microservice': [
      { name: 'CI', state: 'active' },
      { name: 'Security Scan', state: 'disabled_inactivity' },
    ],
  })
  assert.deepEqual(report, ['nest-template-microservice: Security Scan is disabled_inactivity'])
})

test('passes when every workflow is enabled', () => {
  assert.deepEqual(disabledWorkflows({ 'gin-template-monolith': [{ name: 'CI', state: 'active' }] }), [])
})

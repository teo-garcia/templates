import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// GitHub disables scheduled workflows in repositories without recent activity
// ("disabled_inactivity"), which silently stops weekly security scans. Every
// Active and Paused repository must keep all of its workflows enabled.

const OWNER = 'teo-garcia'

const section = (governance, start, end) => {
  const from = governance.indexOf(start)
  if (from === -1) throw new Error(`GOVERNANCE.md has no "${start}" section`)
  const to = governance.indexOf(end, from + start.length)
  return governance.slice(from, to === -1 ? undefined : to)
}

export const governedRepositories = (governance) => {
  const active = section(governance, '### Active repositories', '###')
  const paused = section(governance, '### Microservice pause', '###')
  const names = new Set()
  for (const text of [active, paused]) {
    for (const [, name] of text.matchAll(/`([a-z0-9-]+-(?:template|config|stack)[a-z0-9-]*)`/g)) {
      names.add(name)
    }
  }
  if (names.size === 0) throw new Error('found no Active or Paused repositories in GOVERNANCE.md')
  return [...names].sort()
}

export const disabledWorkflows = (workflowsByRepo) =>
  Object.entries(workflowsByRepo).flatMap(([repo, workflows]) =>
    workflows
      .filter((workflow) => workflow.state !== 'active')
      .map((workflow) => `${repo}: ${workflow.name} is ${workflow.state}`)
  )

const fetchWorkflows = async (repo, token) => {
  const response = await fetch(`https://api.github.com/repos/${OWNER}/${repo}/actions/workflows?per_page=100`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  if (!response.ok) throw new Error(`${repo}: GitHub API returned ${response.status}`)
  const body = await response.json()
  return body.workflows.map(({ name, state }) => ({ name, state }))
}

const main = async () => {
  const governance = readFileSync(new URL('../../GOVERNANCE.md', import.meta.url), 'utf8')
  const repos = governedRepositories(governance)
  const token = process.env.GITHUB_TOKEN
  const workflowsByRepo = {}
  for (const repo of repos) workflowsByRepo[repo] = await fetchWorkflows(repo, token)

  const disabled = disabledWorkflows(workflowsByRepo)
  if (disabled.length > 0) {
    throw new Error(
      `Disabled workflows (re-enable with gh workflow enable -R ${OWNER}/<repo> "<name>"):\n${disabled.join('\n')}`
    )
  }
  console.log(`Workflows enabled in all ${repos.length} Active and Paused repositories`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}

import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

const baseUrl = process.env.OPS_API_URL ?? `http://127.0.0.1:${process.env.OPS_PORT ?? 3011}`

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options)
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json()
    : await response.text()
  if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status})`)
  return result
}

function showTasks(tasks) {
  for (const task of tasks) {
    const last = task.lastStatus === 'idle' ? 'not run yet' : `${task.lastStatus} at ${task.lastRunAt}`
    console.log(`  ${task.enabled ? '●' : '○'} ${task.id.padEnd(14)} ${task.name} — ${task.status}; ${last}`)
  }
}

console.log(`\n  NODE OPS CLI  ·  ${baseUrl}`)
try {
  const health = await request('/api/health')
  console.log(`  API ${health.status} · ${health.node} · uptime ${health.uptimeSeconds}s`)
} catch (error) {
  console.error(`  API unavailable: ${error.message}`)
  console.error('  Start it in another terminal with: npm run ops-dashboard')
  process.exitCode = 1
  process.exit()
}

console.log('\n  Commands: list · run <task-id> · toggle <task-id> · assert · help · exit\n')
const terminal = createInterface({ input: stdin, output: stdout, prompt: 'ops> ' })
if (stdin.isTTY) terminal.prompt()
for await (const rawCommand of terminal) {
  const [command, argument] = rawCommand.trim().split(/\s+/, 2)
  try {
    if (command === 'exit' || command === 'quit') break
    if (command === 'list') showTasks(await request('/api/jobs'))
    else if (command === 'run' && argument) {
      const result = await request(`/api/jobs/${encodeURIComponent(argument)}/run`, { method: 'POST' })
      console.log(`  ${result.task.name} completed: ${JSON.stringify(result.result)}`)
    } else if (command === 'toggle' && argument) {
      const task = await request(`/api/jobs/${encodeURIComponent(argument)}/toggle`, { method: 'POST' })
      console.log(`  ${task.name} is now ${task.status}.`)
    } else if (command === 'assert') {
      const result = await request('/api/assertions')
      console.log(`  ${result.passed}/${result.total} assertions passed`)
      for (const check of result.checks) console.log(`  ${check.status === 'passed' ? '✓' : '✗'} ${check.name}${check.message ? `: ${check.message}` : ''}`)
    } else if (command === 'help' || !command) {
      console.log('  list · run <task-id> · toggle <task-id> · assert · help · exit')
    } else {
      console.log('  Unknown command. Type "help" to see available commands.')
    }
  } catch (error) {
    console.error(`  Error: ${error.message}`)
  }
  if (stdin.isTTY && !terminal.closed) terminal.prompt()
}
terminal.close()
console.log('  CLI closed.\n')

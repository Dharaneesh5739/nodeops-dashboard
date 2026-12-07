import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const demoDirectory = mkdtempSync(join(tmpdir(), 'node-sync-async-'))
const syncFile = join(demoDirectory, 'sync-record.txt')
const asyncFile = join(demoDirectory, 'async-record.txt')

async function runAsyncFileOperations() {
  await writeFile(asyncFile, 'Record created asynchronously.\n', 'utf8')
  const firstRead = await readFile(asyncFile, 'utf8')
  await appendFile(asyncFile, 'Record updated asynchronously.\n', 'utf8')
  const finalRead = await readFile(asyncFile, 'utf8')

  console.log(`Async first read: ${firstRead.trimEnd()}`)
  console.log('Async write complete.')
  console.log('Async final contents:')
  console.log(finalRead.trimEnd())
}

try {
  console.log('Synchronous file operations (each call blocks until it completes):')
  writeFileSync(syncFile, 'Record created synchronously.\n', 'utf8')
  console.log(`Sync first read: ${readFileSync(syncFile, 'utf8').trimEnd()}`)
  appendFileSync(syncFile, 'Record updated synchronously.\n', 'utf8')
  console.log('Sync write complete.')
  console.log('Sync final contents:')
  console.log(readFileSync(syncFile, 'utf8').trimEnd())

  console.log('\nAsynchronous file operations (execution can continue while I/O is pending):')
  const asyncWork = runAsyncFileOperations()
  console.log('Main thread continues while async file operations are pending.')
  await asyncWork
} finally {
  rmSync(demoDirectory, { recursive: true, force: true })
}

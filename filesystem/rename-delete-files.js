import { access, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const demoDirectory = await mkdtemp(join(tmpdir(), 'node-file-operations-'))
const originalFile = join(demoDirectory, 'employee-draft.txt')
const renamedFile = join(demoDirectory, 'employee-record.txt')

async function removeIfPresent(filePath) {
  try {
    await unlink(filePath)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

try {
  await writeFile(originalFile, 'Employee: Olivia Chen\nDepartment: Engineering\n', {
    encoding: 'utf8',
    flag: 'wx',
  })
  console.log('Created employee-draft.txt')

  await rename(originalFile, renamedFile)
  console.log('Renamed employee-draft.txt to employee-record.txt')
  console.log('Renamed file contents:')
  console.log((await readFile(renamedFile, 'utf8')).trimEnd())

  await unlink(renamedFile)
  console.log('Deleted employee-record.txt')

  try {
    await access(renamedFile)
    throw new Error('Delete verification failed: employee-record.txt still exists')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    console.log('Verified: employee-record.txt no longer exists')
  }
} finally {
  await removeIfPresent(originalFile)
  await removeIfPresent(renamedFile)
  await rmdir(demoDirectory)
}

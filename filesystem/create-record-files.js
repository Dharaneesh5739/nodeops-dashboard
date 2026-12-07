import { mkdir, readFile, writeFile } from 'node:fs/promises'

const dataDirectory = new URL('../data/', import.meta.url)
const employeeFile = new URL('employees.txt', dataDirectory)
const studentFile = new URL('students.txt', dataDirectory)

const employeeRecords = [
  'Employee Records',
  'ID: 101 | Name: Olivia Chen | Department: Engineering',
  'ID: 102 | Name: Noah Patel | Department: Design',
].join('\n')

const studentRecords = [
  'Student Records',
  'ID: S201 | Name: Maya Singh | Course: Computer Science',
  'ID: S202 | Name: Ethan Brown | Course: Mathematics',
].join('\n')

await mkdir(dataDirectory, { recursive: true })
await writeFile(employeeFile, `${employeeRecords}\n`, 'utf8')
await writeFile(studentFile, `${studentRecords}\n`, 'utf8')

console.log(`Created ${employeeFile.pathname.split('/').pop()}:`)
console.log(await readFile(employeeFile, 'utf8'))
console.log(`Created ${studentFile.pathname.split('/').pop()}:`)
console.log(await readFile(studentFile, 'utf8'))

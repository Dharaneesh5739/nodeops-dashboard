import { appendFile, readFile, writeFile } from 'node:fs/promises'

const dataDirectory = new URL('../data/', import.meta.url)
const employeeFile = new URL('employees.txt', dataDirectory)
const studentFile = new URL('students.txt', dataDirectory)

const newEmployee = 'ID: 103 | Name: Ava Martinez | Department: Marketing'
const employeeContents = await readFile(employeeFile, 'utf8')

if (!employeeContents.split(/\r?\n/).includes(newEmployee)) {
  const lineBreak = employeeContents.endsWith('\n') ? '' : '\n'
  await appendFile(employeeFile, `${lineBreak}${newEmployee}\n`, 'utf8')
  console.log('Appended employee record 103.')
} else {
  console.log('Employee record 103 already exists; no duplicate added.')
}

const studentContents = await readFile(studentFile, 'utf8')
const oldStudentRecord = 'ID: S202 | Name: Ethan Brown | Course: Mathematics'
const updatedStudentRecord = 'ID: S202 | Name: Ethan Brown | Course: Applied Mathematics'

if (studentContents.includes(oldStudentRecord)) {
  await writeFile(studentFile, studentContents.replace(oldStudentRecord, updatedStudentRecord), 'utf8')
  console.log('Updated student S202 course to Applied Mathematics.')
} else if (studentContents.includes(updatedStudentRecord)) {
  console.log('Student S202 already has the updated course.')
} else {
  throw new Error('Could not find the expected S202 record in students.txt')
}

console.log('\nUpdated employees.txt:')
console.log((await readFile(employeeFile, 'utf8')).trimEnd())
console.log('\nUpdated students.txt:')
console.log((await readFile(studentFile, 'utf8')).trimEnd())

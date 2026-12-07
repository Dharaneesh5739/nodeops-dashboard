const { readFile, mkdir, rename, rm, writeFile } = require('node:fs/promises')
const path = require('node:path')
const { EventEmitter } = require('node:events')

const defaultFilePath = path.resolve(__dirname, '..', 'data', 'managed-employees.json')

function createEmployeeStore(filePath = defaultFilePath) {
  const resolvedFilePath = path.resolve(filePath)
  const events = new EventEmitter()
  let operationQueue = Promise.resolve()
  let temporaryFileSequence = 0

  async function readEmployees() {
    const records = JSON.parse(await readFile(resolvedFilePath, 'utf8'))
    if (!Array.isArray(records)) {
      throw new TypeError('Employee data file must contain a JSON array')
    }
    return records
  }

  async function writeEmployees(records) {
    temporaryFileSequence += 1
    const temporaryFilePath = `${resolvedFilePath}.${process.pid}.${temporaryFileSequence}.tmp`
    await writeFile(temporaryFilePath, `${JSON.stringify(records, null, 2)}\n`, 'utf8')
    try {
      await rename(temporaryFilePath, resolvedFilePath)
    } catch (error) {
      await rm(temporaryFilePath, { force: true })
      throw error
    }
  }

  function enqueue(operation) {
    const result = operationQueue.then(operation)
    operationQueue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  function validateEmployee(employee, requiredFields) {
    if (!employee || typeof employee !== 'object' || Array.isArray(employee)) {
      throw new TypeError('Employee details must be an object')
    }

    const fields = ['name', 'email', 'department', 'role']
    for (const field of Object.keys(employee)) {
      if (!fields.includes(field)) {
        throw new TypeError(`Cannot set employee field: ${field}`)
      }
    }

    const validated = {}
    for (const field of requiredFields) {
      if (typeof employee[field] !== 'string' || employee[field].trim() === '') {
        throw new TypeError(`Employee ${field} must be a non-empty string`)
      }
      validated[field] = employee[field].trim()
    }
    return validated
  }

  async function initialize() {
    await mkdir(path.dirname(resolvedFilePath), { recursive: true })
    try {
      const contents = await readFile(resolvedFilePath, 'utf8')
      if (!Array.isArray(JSON.parse(contents))) {
        throw new TypeError('Employee data file must contain a JSON array')
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await writeFile(resolvedFilePath, '[]\n', 'utf8')
    }
  }

  function listEmployees() {
    return enqueue(() => readEmployees())
  }

  function getEmployee(id) {
    return enqueue(async () => {
      const employees = await readEmployees()
      const employee = employees.find((record) => record.id === id)
      return employee ? { ...employee } : null
    })
  }

  function addEmployee(details) {
    const employeeDetails = validateEmployee(details, ['name', 'email', 'department', 'role'])
    return enqueue(async () => {
      const employees = await readEmployees()
      const nextId = employees.reduce((highestId, employee) => Math.max(highestId, employee.id), 0) + 1
      const employee = { id: nextId, ...employeeDetails }
      await writeEmployees([...employees, employee])
      events.emit('employeeRegistered', { ...employee })
      return { ...employee }
    })
  }

  function updateEmployee(id, updates) {
    if (!Number.isInteger(id) || id < 1) {
      throw new TypeError('Employee ID must be a positive integer')
    }
    const employeeUpdates = validateEmployee(updates, Object.keys(updates ?? {}))
    if (Object.keys(employeeUpdates).length === 0) {
      throw new TypeError('Provide at least one employee field to update')
    }

    return enqueue(async () => {
      const employees = await readEmployees()
      const employeeIndex = employees.findIndex((employee) => employee.id === id)
      if (employeeIndex === -1) return null

      const updatedEmployee = { ...employees[employeeIndex], ...employeeUpdates }
      employees[employeeIndex] = updatedEmployee
      await writeEmployees(employees)
      events.emit('employeeUpdated', { ...updatedEmployee })
      return { ...updatedEmployee }
    })
  }

  function deleteEmployee(id) {
    if (!Number.isInteger(id) || id < 1) {
      throw new TypeError('Employee ID must be a positive integer')
    }

    return enqueue(async () => {
      const employees = await readEmployees()
      const employeeIndex = employees.findIndex((employee) => employee.id === id)
      if (employeeIndex === -1) return null

      const [deletedEmployee] = employees.splice(employeeIndex, 1)
      await writeEmployees(employees)
      events.emit('employeeDeleted', { ...deletedEmployee })
      return { ...deletedEmployee }
    })
  }

  return {
    addEmployee,
    deleteEmployee,
    events,
    getEmployee,
    initialize,
    listEmployees,
    updateEmployee,
  }
}

module.exports = { createEmployeeStore }

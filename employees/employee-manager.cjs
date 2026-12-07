const { EventEmitter } = require('node:events')

const employees = []
let nextEmployeeId = 1
const employeeEvents = new EventEmitter()

function addEmployee(employee) {
  if (!employee || typeof employee !== 'object' || Array.isArray(employee)) {
    throw new TypeError('Employee must be an object')
  }

  for (const field of ['name', 'email', 'department', 'role']) {
    if (typeof employee[field] !== 'string' || employee[field].trim() === '') {
      throw new TypeError(`Employee ${field} must be a non-empty string`)
    }
  }

  const newEmployee = {
    id: nextEmployeeId,
    name: employee.name.trim(),
    email: employee.email.trim(),
    department: employee.department.trim(),
    role: employee.role.trim(),
  }

  nextEmployeeId += 1
  employees.push(newEmployee)
  employeeEvents.emit('employeeAdded', { ...newEmployee })
  return { ...newEmployee }
}

function searchEmployees(searchTerm) {
  if (typeof searchTerm !== 'string' || searchTerm.trim() === '') {
    throw new TypeError('Search term must be a non-empty string')
  }

  const normalizedTerm = searchTerm.trim().toLowerCase()
  return employees
    .filter((employee) =>
      [employee.name, employee.email, employee.department, employee.role]
        .some((value) => value.toLowerCase().includes(normalizedTerm)),
    )
    .map((employee) => ({ ...employee }))
}

function updateEmployee(id, updates) {
  if (!Number.isInteger(id) || id < 1) {
    throw new TypeError('Employee id must be a positive integer')
  }
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new TypeError('Updates must be an object')
  }

  const employeeIndex = employees.findIndex((employee) => employee.id === id)
  if (employeeIndex === -1) return null

  const editableFields = ['name', 'email', 'department', 'role']
  const updatedEmployee = { ...employees[employeeIndex] }
  for (const [field, value] of Object.entries(updates)) {
    if (!editableFields.includes(field)) {
      throw new TypeError(`Cannot update employee field: ${field}`)
    }
    if (typeof value !== 'string' || value.trim() === '') {
      throw new TypeError(`Employee ${field} must be a non-empty string`)
    }
    updatedEmployee[field] = value.trim()
  }

  employees[employeeIndex] = updatedEmployee
  employeeEvents.emit('employeeUpdated', { ...updatedEmployee })
  return { ...updatedEmployee }
}

function deleteEmployee(id) {
  if (!Number.isInteger(id) || id < 1) {
    throw new TypeError('Employee id must be a positive integer')
  }

  const employeeIndex = employees.findIndex((employee) => employee.id === id)
  if (employeeIndex === -1) return null

  const [deletedEmployee] = employees.splice(employeeIndex, 1)
  employeeEvents.emit('employeeDeleted', { ...deletedEmployee })
  return { ...deletedEmployee }
}

module.exports = {
  addEmployee,
  employeeEvents,
  searchEmployees,
  updateEmployee,
  deleteEmployee,
}

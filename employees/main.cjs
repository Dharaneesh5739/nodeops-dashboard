const {
  addEmployee,
  employeeEvents,
  searchEmployees,
  updateEmployee,
  deleteEmployee,
} = require('./employee-manager.cjs')

employeeEvents.on('employeeAdded', (employee) => {
  console.log(`[Activity] Added ${employee.name} (ID: ${employee.id})`)
})
employeeEvents.on('employeeUpdated', (employee) => {
  console.log(`[Activity] Updated ${employee.name} (ID: ${employee.id})`)
})
employeeEvents.on('employeeDeleted', (employee) => {
  console.log(`[Activity] Deleted ${employee.name} (ID: ${employee.id})`)
})

const olivia = addEmployee({
  name: 'Olivia Chen',
  email: 'olivia@example.com',
  department: 'Engineering',
  role: 'Developer',
})
const noah = addEmployee({
  name: 'Noah Patel',
  email: 'noah@example.com',
  department: 'Design',
  role: 'UX Designer',
})

console.log('Added employees:')
console.log(JSON.stringify([olivia, noah], null, 2))

console.log('\nSearch "engineering":')
console.log(JSON.stringify(searchEmployees('engineering'), null, 2))

console.log('\nUpdated employee:')
console.log(JSON.stringify(updateEmployee(olivia.id, { role: 'Senior Developer' }), null, 2))

console.log('\nDeleted employee:')
console.log(JSON.stringify(deleteEmployee(noah.id), null, 2))

console.log('\nRemaining employees:')
console.log(JSON.stringify(searchEmployees('example.com'), null, 2))

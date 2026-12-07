const employeeRows = document.querySelector('#employeeRows')
const emptyState = document.querySelector('#emptyState')
const loadingState = document.querySelector('#loadingState')
const employeeDialog = document.querySelector('#employeeDialog')
const employeeForm = document.querySelector('#employeeForm')
const feedback = document.querySelector('#feedback')
const formError = document.querySelector('#formError')
const searchInput = document.querySelector('#searchInput')

let employees = []
let editingEmployeeId = null

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const data = response.status === 204 ? null : await response.json()
  if (!response.ok) throw new Error(data?.error || 'Request failed. Please try again.')
  return data
}

function showFeedback(message, isError = false) {
  feedback.textContent = message
  feedback.classList.toggle('error', isError)
  feedback.hidden = false
  if (!isError) {
    window.clearTimeout(showFeedback.timeout)
    showFeedback.timeout = window.setTimeout(() => {
      feedback.hidden = true
    }, 3500)
  }
}

function renderEmployees() {
  const query = searchInput.value.trim().toLowerCase()
  const visibleEmployees = employees.filter((employee) =>
    [employee.name, employee.email, employee.department, employee.role]
      .some((value) => value.toLowerCase().includes(query)),
  )

  employeeRows.replaceChildren()
  for (const employee of visibleEmployees) {
    const row = document.createElement('tr')
    const identityCell = document.createElement('td')
    const identity = document.createElement('div')
    const avatar = document.createElement('span')
    const name = document.createElement('span')
    const email = document.createElement('span')
    const departmentCell = document.createElement('td')
    const department = document.createElement('span')
    const roleCell = document.createElement('td')
    const emailCell = document.createElement('td')
    const actionsCell = document.createElement('td')
    const actions = document.createElement('div')
    const editButton = document.createElement('button')
    const deleteButton = document.createElement('button')

    identity.className = 'employee-cell'
    avatar.className = 'employee-avatar'
    avatar.textContent = employee.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('')
    name.textContent = employee.name
    email.className = 'employee-email'
    email.textContent = `ID ${employee.id}`
    name.append(email)
    identity.append(avatar, name)
    identityCell.append(identity)
    department.className = 'department-tag'
    department.textContent = employee.department
    departmentCell.append(department)
    roleCell.textContent = employee.role
    emailCell.textContent = employee.email
    actions.className = 'row-actions'
    editButton.className = 'small-button'
    editButton.type = 'button'
    editButton.textContent = 'Edit'
    editButton.addEventListener('click', () => openEditDialog(employee))
    deleteButton.className = 'small-button delete'
    deleteButton.type = 'button'
    deleteButton.textContent = 'Delete'
    deleteButton.addEventListener('click', () => removeEmployee(employee))
    actions.append(editButton, deleteButton)
    actionsCell.append(actions)
    row.append(identityCell, departmentCell, roleCell, emailCell, actionsCell)
    employeeRows.append(row)
  }

  const hasEmployees = employees.length > 0
  document.querySelector('#totalEmployees').textContent = String(employees.length)
  document.querySelector('#totalDepartments').textContent = String(new Set(employees.map((employee) => employee.department)).size)
  document.querySelector('#recordCount').textContent = String(employees.length)
  document.querySelector('#resultsLabel').textContent = `Showing ${visibleEmployees.length} of ${employees.length} employees`
  emptyState.hidden = hasEmployees
  if (hasEmployees && visibleEmployees.length === 0) {
    emptyState.hidden = false
    emptyState.querySelector('h3').textContent = 'No matching employees'
    emptyState.querySelector('p').textContent = 'Try a different name, email, department, or role.'
    document.querySelector('#emptyAddButton').hidden = true
  } else {
    emptyState.querySelector('h3').textContent = 'No employees yet'
    emptyState.querySelector('p').textContent = 'Add your first employee to start building the directory.'
    document.querySelector('#emptyAddButton').hidden = false
  }
}

async function loadEmployees() {
  loadingState.hidden = false
  emptyState.hidden = true
  try {
    employees = await apiRequest('/api/employees')
    renderEmployees()
  } catch (error) {
    showFeedback(error.message, true)
  } finally {
    loadingState.hidden = true
  }
}

function openAddDialog() {
  editingEmployeeId = null
  employeeForm.reset()
  formError.hidden = true
  document.querySelector('#dialogTitle').textContent = 'Add employee'
  document.querySelector('#saveButton').textContent = 'Save employee'
  employeeDialog.showModal()
  employeeForm.elements.name.focus()
}

function openEditDialog(employee) {
  editingEmployeeId = employee.id
  formError.hidden = true
  document.querySelector('#dialogTitle').textContent = 'Edit employee'
  document.querySelector('#saveButton').textContent = 'Save changes'
  for (const field of ['name', 'email', 'department', 'role']) {
    employeeForm.elements[field].value = employee[field]
  }
  employeeDialog.showModal()
  employeeForm.elements.name.focus()
}

async function removeEmployee(employee) {
  if (!window.confirm(`Delete ${employee.name} from the employee directory?`)) return
  try {
    await apiRequest(`/api/employees/${employee.id}`, { method: 'DELETE' })
    showFeedback(`${employee.name} was deleted.`)
    await loadEmployees()
  } catch (error) {
    showFeedback(error.message, true)
  }
}

employeeForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const details = Object.fromEntries(new FormData(employeeForm).entries())
  const isEditing = editingEmployeeId !== null
  const endpoint = isEditing ? `/api/employees/${editingEmployeeId}` : '/api/employees'
  try {
    await apiRequest(endpoint, {
      method: isEditing ? 'PATCH' : 'POST',
      body: JSON.stringify(details),
    })
    employeeDialog.close()
    showFeedback(isEditing ? 'Employee details were updated.' : 'Employee was added successfully.')
    await loadEmployees()
  } catch (error) {
    formError.textContent = error.message
    formError.hidden = false
  }
})

document.querySelector('#addEmployeeButton').addEventListener('click', openAddDialog)
document.querySelector('#emptyAddButton').addEventListener('click', openAddDialog)
document.querySelector('#closeDialogButton').addEventListener('click', () => employeeDialog.close())
document.querySelector('#cancelButton').addEventListener('click', () => employeeDialog.close())
searchInput.addEventListener('input', renderEmployees)

loadEmployees()

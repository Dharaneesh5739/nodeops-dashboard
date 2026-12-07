const fileList = document.querySelector('#fileList')
const fileEmpty = document.querySelector('#fileEmpty')
const recordRows = document.querySelector('#recordRows')
const recordsEmpty = document.querySelector('#recordsEmpty')
const loadingState = document.querySelector('#loadingState')
const logInput = document.querySelector('#logInput')
const toast = document.querySelector('#toast')

let files = []
let selectedFile = null
let currentOffset = 0
let previousOffsets = []
let hasMore = false
let requestSequence = 0
let toastTimer

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes'
  const units = ['Bytes', 'KB', 'MB', 'GB']
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / (1024 ** unitIndex)).toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

function showToast(message) {
  toast.textContent = message
  toast.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.hidden = true
  }, 3500)
}

async function loadFiles() {
  try {
    const response = await fetch('/api/logs')
    if (!response.ok) throw new Error('Could not load log files.')
    files = await response.json()
    renderFiles()
    if (selectedFile) {
      const refreshed = files.find((file) => file.name === selectedFile.name)
      if (refreshed) {
        selectedFile = refreshed
        document.querySelector('#fileMeta').textContent = `${formatBytes(refreshed.size)} · Updated ${new Date(refreshed.modifiedAt).toLocaleString()}`
      } else {
        selectedFile = null
        recordRows.replaceChildren()
        document.querySelector('#selectedFileName').textContent = 'Select a log file'
        document.querySelector('#fileMeta').textContent = 'Choose a file to view its records'
        recordsEmpty.hidden = false
      }
    }
  } catch (error) {
    showToast(error.message)
  }
}

function renderFiles() {
  const query = document.querySelector('#fileSearch').value.trim().toLowerCase()
  const matchingFiles = files.filter((file) => file.name.toLowerCase().includes(query))
  fileList.replaceChildren()
  for (const file of matchingFiles) {
    const button = document.createElement('button')
    button.className = `log-file-button${selectedFile?.name === file.name ? ' active' : ''}`
    button.type = 'button'
    button.addEventListener('click', () => selectFile(file))
    const icon = document.createElement('span')
    icon.className = 'log-file-icon'
    icon.textContent = file.name.split('.').pop().toUpperCase().slice(0, 4)
    const details = document.createElement('span')
    details.className = 'log-file-info'
    const name = document.createElement('span')
    name.className = 'log-file-name'
    name.textContent = file.name
    const size = document.createElement('span')
    size.className = 'log-file-size'
    size.textContent = formatBytes(file.size)
    details.append(name, size)
    button.append(icon, details)
    fileList.append(button)
  }
  document.querySelector('#fileCount').textContent = `${files.length} ${files.length === 1 ? 'file' : 'files'}`
  fileEmpty.hidden = matchingFiles.length > 0
}

function selectFile(file) {
  selectedFile = file
  currentOffset = 0
  previousOffsets = []
  document.querySelector('#selectedFileName').textContent = file.name
  document.querySelector('#fileMeta').textContent = `${formatBytes(file.size)} · Updated ${new Date(file.modifiedAt).toLocaleString()}`
  renderFiles()
  loadRecords()
}

async function loadRecords() {
  if (!selectedFile) return
  const requestId = ++requestSequence
  loadingState.hidden = false
  recordsEmpty.hidden = true
  recordRows.replaceChildren()
  document.querySelector('#resultsSummary').textContent = 'Filtering log records…'
  document.querySelector('#nextPage').disabled = true
  document.querySelector('#previousPage').disabled = true

  const params = new URLSearchParams({
    limit: document.querySelector('#limitSelect').value,
    offset: String(currentOffset),
    level: document.querySelector('#levelSelect').value,
    search: document.querySelector('#recordSearch').value.trim(),
  })
  try {
    const response = await fetch(`/api/logs/${encodeURIComponent(selectedFile.name)}/records?${params}`)
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Could not read log records.')
    if (requestId !== requestSequence) return
    for (const record of result.records) recordRows.append(makeRecordRow(record))

    const firstLine = result.records[0]?.lineNumber
    const lastLine = result.records.at(-1)?.lineNumber
    document.querySelector('#resultsSummary').textContent = result.records.length
      ? `${result.records.length} records · lines ${firstLine}–${lastLine} · scanned ${result.linesScanned.toLocaleString()} lines`
      : `No matching records · scanned ${result.linesScanned.toLocaleString()} lines`
    document.querySelector('#pageSummary').textContent = `Page ${Math.floor(currentOffset / result.limit) + 1}`
    document.querySelector('#previousPage').disabled = previousOffsets.length === 0
    document.querySelector('#nextPage').disabled = !result.hasMore
    hasMore = result.hasMore
    recordsEmpty.hidden = result.records.length > 0
    recordsEmpty.querySelector('strong').textContent = result.records.length
      ? 'Your log records will appear here'
      : 'No records matched these filters'
    recordsEmpty.querySelector('small').textContent = result.records.length
      ? 'Select a file from the library to begin.'
      : 'Try a different search term or log level.'
  } catch (error) {
    if (requestId === requestSequence) showToast(error.message)
  } finally {
    if (requestId === requestSequence) loadingState.hidden = true
  }
}

function makeRecordRow(record) {
  const row = document.createElement('tr')
  const lineNumber = document.createElement('td')
  lineNumber.className = 'line-number'
  lineNumber.textContent = String(record.lineNumber)
  const timestamp = document.createElement('td')
  timestamp.className = 'time-cell'
  timestamp.textContent = record.timestamp || '—'
  const levelCell = document.createElement('td')
  const level = document.createElement('span')
  level.className = `level-pill level-${record.level}`
  level.textContent = record.level
  levelCell.append(level)
  const message = document.createElement('td')
  message.className = 'message-cell'
  message.textContent = record.message
  message.title = record.message
  row.append(lineNumber, timestamp, levelCell, message)
  return row
}

async function uploadFile(file) {
  const extension = file.name.split('.').pop().toLowerCase()
  if (!['log', 'txt', 'jsonl'].includes(extension)) {
    showToast(`${file.name}: supported formats are .log, .txt, and .jsonl.`)
    return
  }

  try {
    const response = await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('POST', `/api/logs?name=${encodeURIComponent(file.name)}`)
      request.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          document.querySelector('#resultsSummary').textContent = `Uploading ${file.name} · ${Math.floor((event.loaded / event.total) * 100)}%`
        }
      })
      request.addEventListener('load', () => {
        let body
        try {
          body = JSON.parse(request.responseText)
        } catch {
          reject(new Error('The server returned an invalid response.'))
          return
        }
        if (request.status >= 200 && request.status < 300) resolve(body)
        else reject(new Error(body.error || 'Could not upload the log file.'))
      })
      request.addEventListener('error', () => reject(new Error('Network error while uploading the log file.')))
      request.send(file)
    })
    await loadFiles()
    const addedFile = files.find((item) => item.name === response.name)
    if (addedFile) selectFile(addedFile)
    showToast(`${response.name} uploaded successfully.`)
  } catch (error) {
    showToast(error.message)
  }
}

document.querySelector('#uploadButton').addEventListener('click', () => logInput.click())
logInput.addEventListener('change', async () => {
  for (const file of logInput.files) await uploadFile(file)
  logInput.value = ''
})
document.querySelector('#refreshButton').addEventListener('click', loadFiles)
document.querySelector('#fileSearch').addEventListener('input', renderFiles)
document.querySelector('#applyFilters').addEventListener('click', () => {
  currentOffset = 0
  previousOffsets = []
  loadRecords()
})
document.querySelector('#recordSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    currentOffset = 0
    previousOffsets = []
    loadRecords()
  }
})
document.querySelector('#levelSelect').addEventListener('change', () => {
  currentOffset = 0
  previousOffsets = []
  loadRecords()
})
document.querySelector('#limitSelect').addEventListener('change', () => {
  currentOffset = 0
  previousOffsets = []
  loadRecords()
})
document.querySelector('#previousPage').addEventListener('click', () => {
  if (!previousOffsets.length) return
  currentOffset = previousOffsets.pop()
  loadRecords()
})
document.querySelector('#nextPage').addEventListener('click', () => {
  if (!hasMore) return
  previousOffsets.push(currentOffset)
  currentOffset += Number(document.querySelector('#limitSelect').value)
  loadRecords()
})

loadFiles()

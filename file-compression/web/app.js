const fileInput = document.querySelector('#fileInput')
const compressionList = document.querySelector('#compressionList')
const emptyState = document.querySelector('#emptyState')
const compressionCount = document.querySelector('#compressionCount')
const dropzone = document.querySelector('#dropzone')

const compressions = []
const terminalStatuses = new Set(['completed', 'failed'])

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes'
  const units = ['Bytes', 'KB', 'MB', 'GB', 'TB']
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / (1024 ** unitIndex)
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.')
  return data
}

function setCompressionCount() {
  compressionCount.textContent = String(compressions.length)
  emptyState.hidden = compressions.length > 0
}

function compressionSavings(compression) {
  if (compression.status !== 'completed') return 'Calculating…'
  const difference = compression.originalSize - compression.compressedSize
  const percentage = compression.originalSize === 0 ? 0 : (difference / compression.originalSize) * 100
  return difference >= 0
    ? `${formatBytes(difference)} saved (${percentage.toFixed(1)}%)`
    : `${formatBytes(Math.abs(difference))} larger (${Math.abs(percentage).toFixed(1)}%)`
}

function updateCompressionCard(compression) {
  const { progress, percentage, statusLabel, originalValue, compressedValue, savings, progressLabel, downloadLink, removeButton, errorLabel } = compression.elements
  progress.value = compression.progress
  percentage.textContent = `${compression.progress}%`
  statusLabel.textContent = compression.status === 'completed'
    ? 'Complete'
    : compression.status === 'failed'
      ? 'Failed'
      : compression.status === 'compressing'
        ? 'Compressing…'
        : compression.status === 'uploading'
          ? 'Streaming…'
          : 'Preparing…'
  statusLabel.classList.toggle('is-complete', compression.status === 'completed')
  statusLabel.classList.toggle('is-error', compression.status === 'failed')
  originalValue.textContent = formatBytes(compression.originalSize)
  compressedValue.textContent = compression.status === 'completed'
    ? formatBytes(compression.compressedSize)
    : compression.compressedSize > 0
      ? `${formatBytes(compression.compressedSize)} so far`
      : '—'
  savings.textContent = compressionSavings(compression)
  progressLabel.textContent = compression.status === 'completed'
    ? 'Stream finished'
    : `${formatBytes(compression.originalBytes)} of ${formatBytes(compression.originalSize)} processed`
  downloadLink.hidden = compression.status !== 'completed'
  if (compression.downloadUrl) downloadLink.href = compression.downloadUrl
  removeButton.hidden = !terminalStatuses.has(compression.status)
  errorLabel.hidden = !compression.error
  errorLabel.textContent = compression.error || ''
}

function makeButton(label, action, extraClass = '') {
  const button = document.createElement('button')
  button.className = `action-button ${extraClass}`.trim()
  button.type = 'button'
  button.textContent = label
  button.addEventListener('click', action)
  return button
}

function createCompressionCard(compression) {
  const card = document.createElement('article')
  card.className = 'compression-card'

  const fileIcon = document.createElement('div')
  fileIcon.className = 'file-icon'
  fileIcon.textContent = 'GZ'

  const main = document.createElement('div')
  main.className = 'file-main'
  const topLine = document.createElement('div')
  topLine.className = 'file-topline'
  const name = document.createElement('span')
  name.className = 'file-name'
  name.textContent = compression.name
  const statusLabel = document.createElement('span')
  statusLabel.className = 'file-status'
  topLine.append(name, statusLabel)

  const stats = document.createElement('div')
  stats.className = 'size-stats'
  const originalStat = document.createElement('div')
  const originalLabel = document.createElement('span')
  originalLabel.textContent = 'Original'
  const originalValue = document.createElement('strong')
  originalStat.append(originalLabel, originalValue)
  const compressedStat = document.createElement('div')
  const compressedLabel = document.createElement('span')
  compressedLabel.textContent = 'Compressed'
  const compressedValue = document.createElement('strong')
  compressedStat.append(compressedLabel, compressedValue)
  const savingsStat = document.createElement('div')
  const savingsLabel = document.createElement('span')
  savingsLabel.textContent = 'Savings'
  const savings = document.createElement('strong')
  savingsStat.append(savingsLabel, savings)
  stats.append(originalStat, compressedStat, savingsStat)

  const progress = document.createElement('progress')
  progress.className = 'compression-progress'
  progress.max = 100
  progress.value = 0
  const progressRow = document.createElement('div')
  progressRow.className = 'progress-row'
  const progressLabel = document.createElement('span')
  const percentage = document.createElement('span')
  progressRow.append(progressLabel, percentage)
  const errorLabel = document.createElement('div')
  errorLabel.className = 'error-label'
  errorLabel.hidden = true
  main.append(topLine, stats, progress, progressRow, errorLabel)

  const actions = document.createElement('div')
  actions.className = 'file-actions'
  const downloadLink = document.createElement('a')
  downloadLink.className = 'action-button download'
  downloadLink.textContent = 'Download .gz'
  downloadLink.hidden = true
  const removeButton = makeButton('Remove', () => removeCompression(compression))
  removeButton.hidden = true
  actions.append(downloadLink, removeButton)
  card.append(fileIcon, main, actions)

  compression.elements = {
    card,
    progress,
    percentage,
    statusLabel,
    originalValue,
    compressedValue,
    savings,
    progressLabel,
    downloadLink,
    removeButton,
    errorLabel,
  }
  updateCompressionCard(compression)
  return card
}

function applySummary(compression, summary) {
  compression.id = summary.id
  compression.originalBytes = summary.originalBytes
  compression.compressedSize = summary.compressedSize
  compression.progress = summary.progress
  compression.status = summary.status
  compression.downloadUrl = summary.downloadUrl
  compression.error = summary.error
  updateCompressionCard(compression)
}

function sendFile(compression) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', `/api/compressions/${compression.id}/data`)
    request.addEventListener('load', () => {
      let result
      try {
        result = JSON.parse(request.responseText)
      } catch {
        reject(new Error('The server returned an invalid response.'))
        return
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error || 'The file could not be compressed.'))
        return
      }
      resolve(result)
    })
    request.addEventListener('error', () => reject(new Error('Network error while streaming the file.')))
    request.addEventListener('abort', () => reject(new Error('The file stream was interrupted.')))
    request.send(compression.file)
  })
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function pollCompression(compression) {
  while (!terminalStatuses.has(compression.status)) {
    await wait(250)
    try {
      const summary = await requestJson(`/api/compressions/${compression.id}`)
      applySummary(compression, summary)
    } catch (error) {
      compression.status = 'failed'
      compression.error = error.message
      updateCompressionCard(compression)
    }
  }
}

async function startCompression(compression) {
  try {
    const created = await requestJson('/api/compressions', {
      method: 'POST',
      body: JSON.stringify({ name: compression.name, size: compression.originalSize }),
    })
    applySummary(compression, created)
    compression.status = 'uploading'
    updateCompressionCard(compression)

    const polling = pollCompression(compression)
    try {
      const completed = await sendFile(compression)
      applySummary(compression, completed)
    } catch (error) {
      compression.status = 'failed'
      compression.error = error.message
      updateCompressionCard(compression)
    }
    await polling
  } catch (error) {
    compression.status = 'failed'
    compression.error = error.message
    updateCompressionCard(compression)
  }
}

function addFiles(fileList) {
  for (const file of fileList) {
    const compression = {
      file,
      id: null,
      name: file.name,
      originalSize: file.size,
      originalBytes: 0,
      compressedSize: 0,
      progress: 0,
      status: 'preparing',
      downloadUrl: null,
      error: null,
    }
    compressions.unshift(compression)
    compressionList.prepend(createCompressionCard(compression))
    setCompressionCount()
    void startCompression(compression)
  }
  fileInput.value = ''
}

async function removeCompression(compression) {
  if (compression.id) {
    try {
      await requestJson(`/api/compressions/${compression.id}`, { method: 'DELETE' })
    } catch (error) {
      compression.error = error.message
      updateCompressionCard(compression)
      return
    }
  }
  const index = compressions.indexOf(compression)
  if (index !== -1) compressions.splice(index, 1)
  compression.elements.card.remove()
  setCompressionCount()
}

document.querySelector('#browseButton').addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', () => addFiles(fileInput.files))

for (const eventName of ['dragenter', 'dragover']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault()
    dropzone.classList.add('drag-over')
  })
}
for (const eventName of ['dragleave', 'drop']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault()
    dropzone.classList.remove('drag-over')
  })
}
dropzone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files))

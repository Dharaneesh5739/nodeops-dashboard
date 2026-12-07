const chunkSize = 1024 * 1024
const fileInput = document.querySelector('#fileInput')
const uploadList = document.querySelector('#uploadList')
const emptyState = document.querySelector('#emptyState')
const uploadCount = document.querySelector('#uploadCount')
const clearCompletedButton = document.querySelector('#clearCompletedButton')
const dropzone = document.querySelector('#dropzone')

const uploads = []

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

function setUploadCount() {
  uploadCount.textContent = String(uploads.length)
  emptyState.hidden = uploads.length > 0
  clearCompletedButton.disabled = !uploads.some((upload) => upload.status === 'completed')
}

function updateProgress(upload) {
  const { progress, percentage, statusLabel } = upload.elements
  const currentBytes = Math.min(upload.size, upload.sentBytes + upload.currentBytes)
  const percent = upload.size === 0 ? (upload.status === 'completed' ? 100 : 0) : Math.floor((currentBytes / upload.size) * 100)
  progress.value = percent
  percentage.textContent = `${percent}%`
  statusLabel.textContent = upload.status === 'uploading' && upload.pauseRequested
    ? 'Pausing after current chunk…'
    : upload.status === 'uploading' && upload.cancelRequested
      ? 'Cancelling after current chunk…'
      : upload.status === 'completed'
        ? 'Complete'
        : upload.status === 'cancelled'
          ? 'Cancelled'
          : upload.status === 'error'
            ? 'Failed'
            : upload.status === 'paused'
              ? 'Paused'
              : upload.status === 'uploading'
                ? 'Uploading…'
                : 'Preparing…'
  statusLabel.classList.toggle('is-complete', upload.status === 'completed')
  statusLabel.classList.toggle('is-error', upload.status === 'error')
  upload.elements.meta.textContent = upload.status === 'completed'
    ? `${formatBytes(upload.size)} · Uploaded`
    : `${formatBytes(currentBytes)} of ${formatBytes(upload.size)}`

  upload.elements.pauseButton.hidden = upload.status !== 'uploading'
  upload.elements.pauseButton.disabled = upload.pauseRequested || upload.cancelRequested
  upload.elements.resumeButton.hidden = !['paused', 'error'].includes(upload.status)
  upload.elements.resumeButton.textContent = upload.status === 'error' ? 'Retry' : 'Resume'
  upload.elements.cancelButton.hidden = ['completed', 'cancelled'].includes(upload.status)
  upload.elements.cancelButton.disabled = upload.cancelRequested
  upload.elements.cancelButton.textContent = upload.cancelRequested ? 'Cancelling…' : 'Cancel'
  upload.elements.downloadLink.hidden = upload.status !== 'completed'
  upload.elements.deleteButton.hidden = upload.status !== 'completed'
  upload.elements.removeButton.hidden = upload.status !== 'cancelled'
  upload.elements.errorLabel.hidden = upload.status !== 'error'
  upload.elements.errorLabel.textContent = upload.errorMessage || ''
}

function createUploadCard(upload) {
  const card = document.createElement('article')
  card.className = 'upload-card'
  const fileIcon = document.createElement('div')
  fileIcon.className = 'file-icon'
  fileIcon.textContent = upload.name.split('.').pop().slice(0, 4)
  const main = document.createElement('div')
  main.className = 'file-main'
  const topLine = document.createElement('div')
  topLine.className = 'file-topline'
  const name = document.createElement('span')
  name.className = 'file-name'
  name.textContent = upload.name
  const statusLabel = document.createElement('span')
  statusLabel.className = 'file-status'
  const meta = document.createElement('div')
  meta.className = 'file-meta'
  const progress = document.createElement('progress')
  progress.className = 'upload-progress'
  progress.max = 100
  progress.value = 0
  const percentage = document.createElement('div')
  percentage.className = 'file-meta'
  topLine.append(name, statusLabel)
  main.append(topLine, meta, progress, percentage)

  const actions = document.createElement('div')
  actions.className = 'file-actions'
  const pauseButton = makeButton('Pause', () => pauseUpload(upload))
  const resumeButton = makeButton('Resume', () => resumeUpload(upload))
  const cancelButton = makeButton('Cancel', () => cancelUpload(upload), 'cancel')
  const downloadLink = document.createElement('a')
  downloadLink.className = 'action-button download'
  downloadLink.textContent = 'Download'
  downloadLink.hidden = true
  const deleteButton = makeButton('Delete file', () => deleteUpload(upload))
  const removeButton = makeButton('Remove', () => removeUpload(upload))
  actions.append(pauseButton, resumeButton, cancelButton, downloadLink, deleteButton, removeButton)
  const errorLabel = document.createElement('div')
  errorLabel.className = 'file-meta'
  errorLabel.hidden = true
  main.append(errorLabel)
  card.append(fileIcon, main, actions)
  upload.elements = { card, progress, percentage, statusLabel, meta, pauseButton, resumeButton, cancelButton, downloadLink, deleteButton, removeButton, errorLabel }
  updateProgress(upload)
  return card
}

function makeButton(label, action, extraClass = '') {
  const button = document.createElement('button')
  button.className = `action-button ${extraClass}`.trim()
  button.type = 'button'
  button.textContent = label
  button.addEventListener('click', action)
  button.hidden = true
  return button
}

function addFiles(fileList) {
  for (const file of fileList) {
    const upload = {
      file,
      id: null,
      name: file.name,
      size: file.size,
      type: file.type,
      sentBytes: 0,
      currentBytes: 0,
      status: 'uploading',
      pauseRequested: false,
      cancelRequested: false,
      running: false,
      errorMessage: '',
    }
    uploads.push(upload)
    uploadList.prepend(createUploadCard(upload))
    setUploadCount()
    void processUpload(upload)
  }
  fileInput.value = ''
}

async function createRemoteUpload(upload) {
  const result = await requestJson('/api/uploads', {
    method: 'POST',
    body: JSON.stringify({ name: upload.name, size: upload.size, type: upload.type }),
  })
  upload.id = result.id
  upload.sentBytes = result.receivedBytes
}

function sendChunk(upload, blob, offset) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `/api/uploads/${upload.id}/chunks`)
    xhr.setRequestHeader('X-Upload-Offset', String(offset))
    xhr.upload.addEventListener('progress', (event) => {
      upload.currentBytes = event.lengthComputable ? event.loaded : 0
      updateProgress(upload)
    })
    xhr.addEventListener('load', () => {
      upload.currentBytes = 0
      if (xhr.status < 200 || xhr.status >= 300) {
        let message = 'A file chunk could not be uploaded.'
        try {
          message = JSON.parse(xhr.responseText).error || message
        } catch {}
        reject(new Error(message))
        return
      }
      resolve(JSON.parse(xhr.responseText))
    })
    xhr.addEventListener('error', () => reject(new Error('Network error while uploading the file.')))
    xhr.addEventListener('abort', () => reject(new Error('The chunk upload was interrupted.')))
    xhr.send(blob)
  })
}

async function processUpload(upload) {
  if (upload.running) return
  upload.running = true
  upload.status = 'uploading'
  updateProgress(upload)
  try {
    if (!upload.id) await createRemoteUpload(upload)
    else {
      const status = await requestJson(`/api/uploads/${upload.id}`)
      upload.sentBytes = status.receivedBytes
    }

    while (upload.sentBytes < upload.size) {
      if (upload.cancelRequested) {
        await requestJson(`/api/uploads/${upload.id}`, { method: 'DELETE' })
        upload.status = 'cancelled'
        upload.currentBytes = 0
        return
      }
      if (upload.pauseRequested) {
        upload.status = 'paused'
        upload.currentBytes = 0
        return
      }

      const end = Math.min(upload.sentBytes + chunkSize, upload.size)
      const chunk = upload.file.slice(upload.sentBytes, end)
      const result = await sendChunk(upload, chunk, upload.sentBytes)
      upload.sentBytes = result.receivedBytes
      upload.currentBytes = 0
      updateProgress(upload)
    }

    if (upload.cancelRequested) {
      await requestJson(`/api/uploads/${upload.id}`, { method: 'DELETE' })
      upload.status = 'cancelled'
      return
    }
    if (upload.pauseRequested) {
      upload.status = 'paused'
      return
    }

    const completed = await requestJson(`/api/uploads/${upload.id}`, { method: 'POST' })
    upload.status = 'completed'
    upload.downloadUrl = completed.downloadUrl
    upload.elements.downloadLink.href = completed.downloadUrl
    console.log(`[Upload] Finished ${upload.name}`)
  } catch (error) {
    upload.currentBytes = 0
    upload.status = 'error'
    upload.errorMessage = error.message
  } finally {
    upload.running = false
    updateProgress(upload)
    setUploadCount()
  }
}

function pauseUpload(upload) {
  upload.pauseRequested = true
  updateProgress(upload)
}

function resumeUpload(upload) {
  upload.pauseRequested = false
  upload.cancelRequested = false
  upload.errorMessage = ''
  void processUpload(upload)
}

function cancelUpload(upload) {
  upload.cancelRequested = true
  upload.pauseRequested = false
  updateProgress(upload)
  if (!upload.running) void processUpload(upload)
}

async function deleteUpload(upload) {
  try {
    await requestJson(`/api/uploads/${upload.id}`, { method: 'DELETE' })
    removeUpload(upload)
  } catch (error) {
    upload.status = 'error'
    upload.errorMessage = error.message
    updateProgress(upload)
  }
}

function removeUpload(upload) {
  const index = uploads.indexOf(upload)
  if (index !== -1) uploads.splice(index, 1)
  upload.elements.card.remove()
  setUploadCount()
}

clearCompletedButton.addEventListener('click', async () => {
  const completedUploads = uploads.filter((upload) => upload.status === 'completed')
  await Promise.all(completedUploads.map((upload) => deleteUpload(upload)))
})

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

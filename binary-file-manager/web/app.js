const fileInput = document.querySelector('#fileInput')
const fileList = document.querySelector('#fileList')
const fileCount = document.querySelector('#fileCount')
const emptyFiles = document.querySelector('#emptyFiles')
const viewerTitle = document.querySelector('#viewerTitle')
const fileMeta = document.querySelector('#fileMeta')
const hexView = document.querySelector('#hexView')
const previewFooter = document.querySelector('#previewFooter')
const downloadButton = document.querySelector('#downloadButton')
const deleteButton = document.querySelector('#deleteButton')
const notice = document.querySelector('#notice')
const writeForm = document.querySelector('#writeForm')
const binaryName = document.querySelector('#binaryName')
const hexInput = document.querySelector('#hexInput')

let selectedFileName = null

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes'
  const units = ['Bytes', 'KB', 'MB', 'GB']
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / (1024 ** unitIndex)
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body && typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.')
  return data
}

function showNotice(message, isError = false) {
  notice.textContent = message
  notice.classList.toggle('is-error', isError)
  notice.hidden = !message
}

function fileUrl(name, suffix = '') {
  return `/api/files/${encodeURIComponent(name)}${suffix}`
}

function renderFileList(files) {
  fileCount.textContent = String(files.length)
  emptyFiles.hidden = files.length > 0
  fileList.replaceChildren()

  for (const file of files) {
    const button = document.createElement('button')
    button.className = 'file-row'
    button.type = 'button'
    button.classList.toggle('is-selected', file.name === selectedFileName)
    const icon = document.createElement('span')
    icon.className = 'file-icon'
    icon.textContent = file.name.split('.').pop().slice(0, 4).toUpperCase() || 'BIN'
    const details = document.createElement('span')
    details.className = 'file-details'
    const name = document.createElement('strong')
    name.textContent = file.name
    const size = document.createElement('span')
    size.textContent = formatBytes(file.size)
    details.append(name, size)
    const arrow = document.createElement('span')
    arrow.className = 'file-arrow'
    arrow.textContent = '›'
    button.append(icon, details, arrow)
    button.addEventListener('click', () => void selectFile(file.name))
    fileList.append(button)
  }
}

async function refreshFiles() {
  try {
    const result = await requestJson('/api/files')
    renderFileList(result.files)
    if (selectedFileName && result.files.some((file) => file.name === selectedFileName)) {
      await selectFile(selectedFileName, false)
    } else if (result.files.length > 0) {
      await selectFile(result.files[0].name, false)
    } else {
      selectedFileName = null
      showEmptyPreview()
    }
  } catch (error) {
    showNotice(error.message, true)
  }
}

function showEmptyPreview() {
  viewerTitle.textContent = 'Select a file'
  fileMeta.textContent = 'Choose a file to read its bytes'
  hexView.replaceChildren()
  const empty = document.createElement('div')
  empty.className = 'empty-preview'
  empty.textContent = 'Select a file to inspect its binary contents.'
  hexView.append(empty)
  previewFooter.textContent = 'Hex preview · first 256 bytes'
  downloadButton.hidden = true
  deleteButton.hidden = true
}

async function selectFile(name, updateList = true) {
  try {
    const file = await requestJson(fileUrl(name))
    selectedFileName = file.name
    viewerTitle.textContent = file.name
    fileMeta.textContent = `${formatBytes(file.size)} · Updated ${new Date(file.updatedAt).toLocaleString()}`
    downloadButton.href = fileUrl(file.name, '/download')
    downloadButton.download = file.name
    downloadButton.hidden = false
    deleteButton.hidden = false
    hexView.replaceChildren()
    if (file.rows.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'empty-preview'
      empty.textContent = 'This file contains no bytes.'
      hexView.append(empty)
    } else {
      for (const row of file.rows) {
        const line = document.createElement('div')
        line.className = 'hex-row'
        const offset = document.createElement('span')
        offset.className = 'hex-offset'
        offset.textContent = row.offset
        const hex = document.createElement('code')
        hex.className = 'hex-bytes'
        hex.textContent = row.hex
        const ascii = document.createElement('code')
        ascii.className = 'ascii-bytes'
        ascii.textContent = row.ascii
        line.append(offset, hex, ascii)
        hexView.append(line)
      }
    }
    previewFooter.textContent = file.hasMore
      ? `Showing ${file.previewBytes} of ${file.size.toLocaleString()} bytes`
      : `${file.previewBytes} ${file.previewBytes === 1 ? 'byte' : 'bytes'} shown`
    if (updateList) {
      const files = await requestJson('/api/files')
      renderFileList(files.files)
    } else {
      for (const button of fileList.querySelectorAll('.file-row')) {
        button.classList.toggle('is-selected', button.querySelector('.file-details strong').textContent === file.name)
      }
    }
    showNotice('')
  } catch (error) {
    showNotice(error.message, true)
  }
}

async function uploadFiles(files) {
  for (const file of files) {
    try {
      const result = await requestJson(fileUrl(file.name), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      })
      selectedFileName = result.name
      showNotice(`Saved ${result.name} (${formatBytes(result.size)}).`)
    } catch (error) {
      showNotice(`${file.name}: ${error.message}`, true)
    }
  }
  fileInput.value = ''
  await refreshFiles()
}

fileInput.addEventListener('change', () => void uploadFiles(fileInput.files))
document.querySelector('#refreshButton').addEventListener('click', () => void refreshFiles())

deleteButton.addEventListener('click', async () => {
  if (!selectedFileName) return
  try {
    await requestJson(fileUrl(selectedFileName), { method: 'DELETE' })
    showNotice(`Deleted ${selectedFileName}.`)
    selectedFileName = null
    await refreshFiles()
  } catch (error) {
    showNotice(error.message, true)
  }
})

writeForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    const result = await requestJson('/api/files', {
      method: 'POST',
      body: JSON.stringify({ name: binaryName.value, hex: hexInput.value }),
    })
    selectedFileName = result.name
    showNotice(`Wrote ${result.size} bytes to ${result.name}.`)
    hexInput.value = ''
    await refreshFiles()
  } catch (error) {
    showNotice(error.message, true)
  }
})

void refreshFiles()

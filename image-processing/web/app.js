const imageInput = document.querySelector('#imageInput')
const imageList = document.querySelector('#imageList')
const imageCount = document.querySelector('#imageCount')
const emptyImages = document.querySelector('#emptyImages')
const selectedName = document.querySelector('#selectedName')
const selectedSubtitle = document.querySelector('#selectedSubtitle')
const imagePreview = document.querySelector('#imagePreview')
const emptyPreview = document.querySelector('#emptyPreview')
const formatValue = document.querySelector('#formatValue')
const dimensionsValue = document.querySelector('#dimensionsValue')
const sizeValue = document.querySelector('#sizeValue')
const colorValue = document.querySelector('#colorValue')
const depthValue = document.querySelector('#depthValue')
const bufferValue = document.querySelector('#bufferValue')
const downloadButton = document.querySelector('#downloadButton')
const deleteButton = document.querySelector('#deleteButton')
const notice = document.querySelector('#notice')
const dropzone = document.querySelector('#dropzone')

let selectedImageId = null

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

function renderImageList(imageItems) {
  imageCount.textContent = String(imageItems.length)
  emptyImages.hidden = imageItems.length > 0
  imageList.replaceChildren()

  for (const image of imageItems) {
    const button = document.createElement('button')
    button.className = 'image-row'
    button.type = 'button'
    button.classList.toggle('is-selected', image.id === selectedImageId)
    const thumbnail = document.createElement('img')
    thumbnail.className = 'image-thumbnail'
    thumbnail.src = image.previewUrl
    thumbnail.alt = ''
    const details = document.createElement('span')
    details.className = 'image-details'
    const name = document.createElement('strong')
    name.textContent = image.name
    const meta = document.createElement('span')
    meta.textContent = `${image.format} · ${image.width} × ${image.height} · ${formatBytes(image.size)}`
    details.append(name, meta)
    const arrow = document.createElement('span')
    arrow.className = 'row-arrow'
    arrow.textContent = '›'
    button.append(thumbnail, details, arrow)
    button.addEventListener('click', () => void selectImage(image.id))
    imageList.append(button)
  }
}

function clearInspector() {
  selectedImageId = null
  selectedName.textContent = 'Select an image'
  selectedSubtitle.textContent = 'Choose an image from the library'
  imagePreview.hidden = true
  imagePreview.removeAttribute('src')
  emptyPreview.hidden = false
  downloadButton.hidden = true
  deleteButton.hidden = true
  formatValue.textContent = '—'
  dimensionsValue.textContent = '—'
  sizeValue.textContent = '—'
  colorValue.textContent = '—'
  depthValue.textContent = '—'
  bufferValue.textContent = '—'
}

async function refreshImages() {
  try {
    const result = await requestJson('/api/images')
    renderImageList(result.images)
    const selected = result.images.find((image) => image.id === selectedImageId) || result.images[0]
    if (selected) {
      await selectImage(selected.id, false)
    } else {
      clearInspector()
    }
  } catch (error) {
    showNotice(error.message, true)
  }
}

async function selectImage(id, updateList = true) {
  try {
    const image = await requestJson(`/api/images/${id}`)
    selectedImageId = image.id
    selectedName.textContent = image.name
    selectedSubtitle.textContent = `${image.mimeType} · Updated ${new Date(image.updatedAt).toLocaleString()}`
    imagePreview.src = `${image.previewUrl}?v=${encodeURIComponent(image.updatedAt)}`
    imagePreview.alt = image.name
    imagePreview.hidden = false
    emptyPreview.hidden = true
    formatValue.textContent = image.format
    dimensionsValue.textContent = `${image.width.toLocaleString()} × ${image.height.toLocaleString()} px`
    sizeValue.textContent = formatBytes(image.size)
    colorValue.textContent = image.colorModel
    depthValue.textContent = image.bitDepth ? `${image.bitDepth}-bit` : 'Not reported'
    bufferValue.textContent = `${image.size.toLocaleString()} bytes`
    downloadButton.href = image.downloadUrl
    downloadButton.download = image.name
    downloadButton.hidden = false
    deleteButton.hidden = false
    if (updateList) {
      const result = await requestJson('/api/images')
      renderImageList(result.images)
    } else {
      for (const button of imageList.querySelectorAll('.image-row')) {
        button.classList.toggle('is-selected', button.querySelector('.image-details strong').textContent === image.name)
      }
    }
    showNotice('')
  } catch (error) {
    showNotice(error.message, true)
  }
}

async function uploadImages(files) {
  for (const file of files) {
    try {
      const query = new URLSearchParams({ name: file.name })
      const image = await requestJson(`/api/images?${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      })
      selectedImageId = image.id
      showNotice(`Added ${image.name} · ${formatBytes(image.size)} · ${image.width} × ${image.height}`)
    } catch (error) {
      showNotice(`${file.name}: ${error.message}`, true)
    }
  }
  imageInput.value = ''
  await refreshImages()
}

imageInput.addEventListener('change', () => void uploadImages(imageInput.files))
document.querySelector('#browseButton').addEventListener('click', () => imageInput.click())
document.querySelector('#refreshButton').addEventListener('click', () => void refreshImages())

deleteButton.addEventListener('click', async () => {
  if (!selectedImageId) return
  try {
    await requestJson(`/api/images/${selectedImageId}`, { method: 'DELETE' })
    showNotice('Image deleted.')
    selectedImageId = null
    await refreshImages()
  } catch (error) {
    showNotice(error.message, true)
  }
})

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
dropzone.addEventListener('drop', (event) => void uploadImages(event.dataTransfer.files))

void refreshImages()

const fileInput = document.querySelector('#fileInput')
const chunkSizeSelect = document.querySelector('#chunkSize')
const jobList = document.querySelector('#jobList')
const jobCount = document.querySelector('#jobCount')
const emptyState = document.querySelector('#emptyState')
const dropzone = document.querySelector('#dropzone')
const notice = document.querySelector('#notice')
const jobs = []
const terminalStatuses = new Set(['completed', 'failed'])

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes'
  const units = ['Bytes', 'KB', 'MB', 'GB']
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / (1024 ** unitIndex)
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

function formatChunkSize(bytes) {
  return `${formatBytes(bytes)} chunks`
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

function renderJob(job) {
  const card = document.createElement('article')
  card.className = 'job-card'

  const icon = document.createElement('div')
  icon.className = 'file-icon'
  icon.textContent = job.name.split('.').pop().slice(0, 4).toUpperCase() || 'FILE'

  const main = document.createElement('div')
  main.className = 'job-main'
  const topLine = document.createElement('div')
  topLine.className = 'job-topline'
  const name = document.createElement('strong')
  name.className = 'file-name'
  name.textContent = job.name
  const status = document.createElement('span')
  status.className = 'job-status'
  topLine.append(name, status)

  const progress = document.createElement('progress')
  progress.className = 'job-progress'
  progress.max = 100
  const progressRow = document.createElement('div')
  progressRow.className = 'progress-row'
  const progressLabel = document.createElement('span')
  const percentage = document.createElement('span')
  progressRow.append(progressLabel, percentage)

  const stats = document.createElement('div')
  stats.className = 'job-stats'
  const sizeStat = makeStat('File size')
  const chunkStat = makeStat('Chunks')
  const chunkSizeStat = makeStat('Chunk size')
  const checksumStat = makeStat('SHA-256')
  stats.append(sizeStat.container, chunkStat.container, chunkSizeStat.container, checksumStat.container)

  const error = document.createElement('div')
  error.className = 'job-error'
  error.hidden = true
  main.append(topLine, progress, progressRow, stats, error)

  const actions = document.createElement('div')
  actions.className = 'job-actions'
  const download = document.createElement('a')
  download.className = 'action-button download'
  download.textContent = 'Download original'
  download.hidden = true
  const remove = document.createElement('button')
  remove.className = 'action-button'
  remove.type = 'button'
  remove.textContent = 'Remove'
  remove.hidden = true
  remove.addEventListener('click', () => void removeJob(job))
  actions.append(download, remove)
  card.append(icon, main, actions)

  job.elements = {
    card,
    status,
    progress,
    progressLabel,
    percentage,
    sizeValue: sizeStat.value,
    chunkValue: chunkStat.value,
    chunkSizeValue: chunkSizeStat.value,
    checksumValue: checksumStat.value,
    error,
    download,
    remove,
  }
  updateJob(job)
  return card
}

function makeStat(label) {
  const container = document.createElement('div')
  container.className = 'stat'
  const title = document.createElement('span')
  title.textContent = label
  const value = document.createElement('strong')
  container.append(title, value)
  return { container, value }
}

function updateJob(job) {
  if (!job.elements) return
  const { status, progress, progressLabel, percentage, sizeValue, chunkValue, chunkSizeValue, checksumValue, error, download, remove } = job.elements
  progress.value = job.progress
  percentage.textContent = `${job.progress}%`
  status.textContent = job.status === 'completed'
    ? 'Reassembled · verified'
    : job.status === 'failed'
      ? 'Failed'
      : job.status === 'reassembling'
        ? 'Reassembling…'
        : job.id
          ? 'Processing chunks…'
          : 'Preparing…'
  status.classList.toggle('is-complete', job.status === 'completed')
  status.classList.toggle('is-error', job.status === 'failed')
  progressLabel.textContent = job.status === 'completed'
    ? `${job.totalChunks} chunks combined`
    : `${job.uploadedChunks} of ${job.totalChunks} chunks · ${formatBytes(job.uploadedBytes)} of ${formatBytes(job.size)}`
  sizeValue.textContent = formatBytes(job.size)
  chunkValue.textContent = `${job.uploadedChunks} / ${job.totalChunks}`
  chunkSizeValue.textContent = formatChunkSize(job.chunkSize)
  checksumValue.textContent = job.sha256 ? `${job.sha256.slice(0, 12)}…` : 'Pending'
  checksumValue.title = job.sha256 || ''
  error.hidden = !job.error
  error.textContent = job.error || ''
  download.hidden = job.status !== 'completed'
  if (job.downloadUrl) download.href = job.downloadUrl
  remove.hidden = !terminalStatuses.has(job.status)
}

function applySummary(job, summary) {
  job.id = summary.id
  job.size = summary.size
  job.chunkSize = summary.chunkSize
  job.totalChunks = summary.totalChunks
  job.uploadedChunks = summary.uploadedChunks
  job.uploadedBytes = summary.uploadedBytes
  job.progress = summary.progress
  job.status = summary.status
  job.error = summary.error
  job.sha256 = summary.sha256
  job.downloadUrl = summary.downloadUrl
  updateJob(job)
}

function addJobCard(job, prepend = true) {
  const card = renderJob(job)
  if (prepend) jobList.prepend(card)
  else jobList.append(card)
}

function updateJobCount() {
  jobCount.textContent = String(jobs.length)
  emptyState.hidden = jobs.length > 0
}

async function refreshJobs() {
  try {
    const result = await requestJson('/api/jobs')
    const existingIds = new Set(jobs.filter((job) => job.id).map((job) => job.id))
    for (const summary of result.jobs) {
      if (existingIds.has(summary.id)) continue
      const job = { ...summary, file: null, elements: null }
      jobs.unshift(job)
      addJobCard(job, false)
    }
    updateJobCount()
    showNotice('')
  } catch (error) {
    showNotice(error.message, true)
  }
}

async function uploadOneFile(file) {
  const job = {
    file,
    id: null,
    name: file.name,
    size: file.size,
    chunkSize: Number(chunkSizeSelect.value),
    totalChunks: Math.ceil(file.size / Number(chunkSizeSelect.value)),
    uploadedChunks: 0,
    uploadedBytes: 0,
    progress: 0,
    status: 'uploading',
    error: null,
    sha256: null,
    downloadUrl: null,
    elements: null,
  }
  jobs.unshift(job)
  addJobCard(job)
  updateJobCount()

  try {
    const created = await requestJson('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({ name: file.name, size: file.size, chunkSize: job.chunkSize }),
    })
    applySummary(job, created)

    for (let index = 0; index < job.totalChunks; index += 1) {
      const start = index * job.chunkSize
      const end = Math.min(start + job.chunkSize, file.size)
      const chunk = file.slice(start, end)
      const summary = await requestJson(`/api/jobs/${job.id}/chunks/${index}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: chunk,
      })
      applySummary(job, summary)
      job.progress = file.size === 0 ? 0 : Math.min(99, Math.floor((summary.uploadedBytes / file.size) * 100))
      updateJob(job)
    }

    job.status = 'reassembling'
    updateJob(job)
    const completed = await requestJson(`/api/jobs/${job.id}/complete`, { method: 'POST' })
    applySummary(job, completed)
    showNotice(`${file.name} reassembled and verified.`)
  } catch (error) {
    job.status = 'failed'
    job.error = error.message
    updateJob(job)
    showNotice(`${file.name}: ${error.message}`, true)
  }
}

async function removeJob(job) {
  if (job.id) {
    try {
      await requestJson(`/api/jobs/${job.id}`, { method: 'DELETE' })
    } catch (error) {
      job.error = error.message
      updateJob(job)
      return
    }
  }
  const index = jobs.indexOf(job)
  if (index !== -1) jobs.splice(index, 1)
  job.elements.card.remove()
  updateJobCount()
}

function addFiles(fileList) {
  for (const file of fileList) void uploadOneFile(file)
  fileInput.value = ''
}

fileInput.addEventListener('change', () => addFiles(fileInput.files))
document.querySelector('#browseButton').addEventListener('click', () => fileInput.click())
document.querySelector('#refreshButton').addEventListener('click', () => void refreshJobs())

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

void refreshJobs()

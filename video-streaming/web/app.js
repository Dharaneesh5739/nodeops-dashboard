const videoList = document.querySelector('#videoList')
const videoPlayer = document.querySelector('#videoPlayer')
const videoInput = document.querySelector('#videoInput')
const playerEmpty = document.querySelector('#playerEmpty')
const playerOverlay = document.querySelector('#playerOverlay')
const libraryEmpty = document.querySelector('#libraryEmpty')
const searchInput = document.querySelector('#searchInput')
const toast = document.querySelector('#toast')

let videos = []
let selectedVideo = null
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
  }, 3000)
}

async function loadVideos() {
  try {
    const response = await fetch('/api/videos')
    if (!response.ok) throw new Error('Could not load the video library.')
    videos = await response.json()
    renderLibrary()
    if (selectedVideo) {
      const currentVideo = videos.find((video) => video.fileName === selectedVideo.fileName)
      if (!currentVideo) clearPlayer()
      else selectedVideo = currentVideo
    }
  } catch (error) {
    showToast(error.message)
  }
}

function renderLibrary() {
  const query = searchInput.value.trim().toLowerCase()
  const visibleVideos = videos.filter((video) => video.fileName.toLowerCase().includes(query))
  videoList.replaceChildren()
  for (const video of visibleVideos) {
    const card = document.createElement('div')
    card.className = `video-row${selectedVideo?.fileName === video.fileName ? ' active' : ''}`
    const selectButton = document.createElement('button')
    selectButton.className = 'video-select'
    selectButton.type = 'button'
    selectButton.setAttribute('aria-label', `Play ${video.fileName}`)
    selectButton.addEventListener('click', () => selectVideo(video))
    const thumbnail = document.createElement('span')
    thumbnail.className = 'thumbnail'
    const playMark = document.createElement('span')
    playMark.textContent = '▶'
    thumbnail.append(playMark)
    const info = document.createElement('span')
    info.className = 'video-info'
    const name = document.createElement('span')
    name.className = 'video-name'
    name.textContent = video.fileName
    const size = document.createElement('span')
    size.className = 'video-size'
    size.textContent = formatBytes(video.size)
    info.append(name, size)
    selectButton.append(thumbnail, info)

    const deleteButton = document.createElement('button')
    deleteButton.className = 'delete-video'
    deleteButton.type = 'button'
    deleteButton.setAttribute('aria-label', `Delete ${video.fileName}`)
    deleteButton.textContent = '⋯'
    deleteButton.addEventListener('click', () => deleteVideo(video))
    card.append(selectButton, deleteButton)
    videoList.append(card)
  }

  document.querySelector('#libraryCount').textContent = `${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`
  libraryEmpty.hidden = videos.length > 0
}

function selectVideo(video) {
  selectedVideo = video
  videoPlayer.hidden = false
  playerEmpty.hidden = true
  playerOverlay.hidden = false
  videoPlayer.src = video.url
  videoPlayer.load()
  document.querySelector('#currentTitle').textContent = video.fileName
  document.querySelector('#currentMeta').textContent = `${formatBytes(video.size)} · ${video.type}`
  document.querySelector('#streamStatus').textContent = 'Loading video stream…'
  document.querySelector('#bufferedTime').textContent = '0 sec'
  renderLibrary()
}

function clearPlayer() {
  videoPlayer.pause()
  videoPlayer.removeAttribute('src')
  videoPlayer.load()
  videoPlayer.hidden = true
  playerEmpty.hidden = false
  playerOverlay.hidden = true
  selectedVideo = null
  document.querySelector('#currentTitle').textContent = 'Nothing selected'
  document.querySelector('#currentMeta').textContent = 'Choose a video from your library or add a new file.'
  document.querySelector('#bufferedTime').textContent = '—'
  renderLibrary()
}

async function uploadVideo(file) {
  const extension = file.name.split('.').pop().toLowerCase()
  if (!['mp4', 'm4v', 'webm', 'ogg', 'ogv', 'mov'].includes(extension)) {
    showToast(`${file.name}: unsupported video format.`)
    return
  }

  const progressToast = document.createElement('div')
  progressToast.className = 'toast'
  progressToast.textContent = `Uploading ${file.name}… 0%`
  document.body.append(progressToast)

  try {
    const uploaded = await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('POST', `/api/videos?name=${encodeURIComponent(file.name)}`)
      request.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
      request.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          progressToast.textContent = `Uploading ${file.name}… ${Math.floor((event.loaded / event.total) * 100)}%`
        }
      })
      request.addEventListener('load', () => {
        if (request.status >= 200 && request.status < 300) {
          resolve(JSON.parse(request.responseText))
        } else {
          let message = 'Video upload failed.'
          try {
            message = JSON.parse(request.responseText).error || message
          } catch {}
          reject(new Error(message))
        }
      })
      request.addEventListener('error', () => reject(new Error('Network error while uploading the video.')))
      request.send(file)
    })
    await loadVideos()
    const video = videos.find((entry) => entry.fileName === uploaded.fileName)
    if (video) selectVideo(video)
    showToast(`${uploaded.fileName} added to your library.`)
  } catch (error) {
    showToast(error.message)
  } finally {
    progressToast.remove()
  }
}

async function deleteVideo(video) {
  if (!window.confirm(`Delete "${video.fileName}" from your library?`)) return
  try {
    const response = await fetch(`/api/videos/${encodeURIComponent(video.fileName)}`, { method: 'DELETE' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Could not delete the video.')
    if (selectedVideo?.fileName === video.fileName) clearPlayer()
    await loadVideos()
    showToast(`${video.fileName} deleted.`)
  } catch (error) {
    showToast(error.message)
  }
}

document.querySelector('#addVideoButton').addEventListener('click', () => videoInput.click())
document.querySelector('#emptyAddButton').addEventListener('click', () => videoInput.click())
document.querySelector('#refreshButton').addEventListener('click', loadVideos)
videoInput.addEventListener('change', async () => {
  for (const file of videoInput.files) await uploadVideo(file)
  videoInput.value = ''
})
searchInput.addEventListener('input', renderLibrary)

videoPlayer.addEventListener('loadedmetadata', () => {
  document.querySelector('#streamStatus').textContent = 'Stream ready'
})
videoPlayer.addEventListener('playing', () => {
  document.querySelector('#streamStatus').textContent = 'Streaming'
})
videoPlayer.addEventListener('waiting', () => {
  document.querySelector('#streamStatus').textContent = 'Buffering…'
})
videoPlayer.addEventListener('pause', () => {
  if (!videoPlayer.ended && selectedVideo) document.querySelector('#streamStatus').textContent = 'Paused'
})
videoPlayer.addEventListener('ended', () => {
  document.querySelector('#streamStatus').textContent = 'Playback complete'
})
videoPlayer.addEventListener('progress', () => {
  if (videoPlayer.buffered.length > 0) {
    const bufferedEnd = videoPlayer.buffered.end(videoPlayer.buffered.length - 1)
    document.querySelector('#bufferedTime').textContent = `${Math.ceil(bufferedEnd)} sec`
  }
})
videoPlayer.addEventListener('error', () => {
  if (selectedVideo) {
    document.querySelector('#streamStatus').textContent = 'Could not play this format'
    showToast('This browser may not support the selected video codec.')
  }
})

loadVideos()

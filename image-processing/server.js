import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { pipeline } from 'node:stream/promises'

const directory = path.dirname(fileURLToPath(import.meta.url))
const imageDirectory = path.resolve(directory, '..', 'data', 'images')
const maximumImageSize = 20 * 1024 * 1024
const maximumImagePixels = 40_000_000
const images = new Map()
const demoImageId = '00000000-0000-4000-8000-000000000001'
const staticPages = new Map([
  ['/', { file: new URL('./web/index.html', import.meta.url), type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: new URL('./web/styles.css', import.meta.url), type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: new URL('./web/app.js', import.meta.url), type: 'text/javascript; charset=utf-8' }],
])

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(data))
}

function httpError(message, statusCode) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function safeImageName(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw httpError('An image file name is required', 400)
  }
  const name = path.basename(value.replace(/\\/g, '/'))
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0)
      return /[<>:"|?*]/.test(character) || code < 32 || code === 127 ? '_' : character
    })
    .join('')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120)
  if (!name || name === '.' || name === '..') {
    throw httpError('The image file name is not valid', 400)
  }
  return name
}

function imageSummary(image) {
  return {
    id: image.id,
    name: image.name,
    size: image.size,
    format: image.format,
    mimeType: image.mimeType,
    width: image.width,
    height: image.height,
    colorModel: image.colorModel,
    bitDepth: image.bitDepth,
    channels: image.channels,
    updatedAt: image.updatedAt,
    previewUrl: `/api/images/${image.id}/preview`,
    downloadUrl: `/api/images/${image.id}/download`,
  }
}

function checkedMetadata(metadata) {
  if (!Number.isSafeInteger(metadata.width) || !Number.isSafeInteger(metadata.height)
    || metadata.width < 1 || metadata.height < 1
    || metadata.width * metadata.height > maximumImagePixels) {
    throw httpError('Image dimensions are invalid or exceed 40 megapixels', 400)
  }
  return metadata
}

function parsePng(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (buffer.length < 26 || !buffer.subarray(0, 8).equals(signature) || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw httpError('The PNG header is incomplete or invalid', 400)
  }
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  const bitDepth = buffer[24]
  const colorModels = {
    0: { colorModel: 'Grayscale', channels: 1 },
    2: { colorModel: 'RGB', channels: 3 },
    3: { colorModel: 'Indexed color', channels: 1 },
    4: { colorModel: 'Grayscale + alpha', channels: 2 },
    6: { colorModel: 'RGBA', channels: 4 },
  }
  const color = colorModels[buffer[25]]
  if (!color) throw httpError('The PNG color type is not supported', 400)
  return checkedMetadata({
    format: 'PNG',
    extension: 'png',
    mimeType: 'image/png',
    width,
    height,
    bitDepth,
    ...color,
  })
}

function parseJpeg(buffer) {
  const isJpeg = buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8
  if (!isJpeg) throw httpError('The JPEG header is incomplete or invalid', 400)
  const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  let offset = 2
  while (offset < buffer.length - 3) {
    if (buffer[offset] !== 0xff) {
      offset += 1
      continue
    }
    while (buffer[offset] === 0xff) offset += 1
    const marker = buffer[offset]
    offset += 1
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > buffer.length) break
    const segmentLength = buffer.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > buffer.length) break
    if (frameMarkers.has(marker) && segmentLength >= 8) {
      const bitDepth = buffer[offset + 2]
      const height = buffer.readUInt16BE(offset + 3)
      const width = buffer.readUInt16BE(offset + 5)
      const channels = buffer[offset + 7]
      return checkedMetadata({
        format: 'JPEG',
        extension: 'jpg',
        mimeType: 'image/jpeg',
        width,
        height,
        bitDepth,
        channels,
        colorModel: channels === 1 ? 'Grayscale' : channels === 4 ? 'CMYK' : 'YCbCr / RGB',
      })
    }
    offset += segmentLength
  }
  throw httpError('JPEG image dimensions could not be found', 400)
}

function parseGif(buffer) {
  const signature = buffer.toString('ascii', 0, 6)
  if (buffer.length < 13 || !['GIF87a', 'GIF89a'].includes(signature)) {
    throw httpError('The GIF header is incomplete or invalid', 400)
  }
  return checkedMetadata({
    format: 'GIF',
    extension: 'gif',
    mimeType: 'image/gif',
    width: buffer.readUInt16LE(6),
    height: buffer.readUInt16LE(8),
    bitDepth: (buffer[10] & 0x07) + 1,
    channels: 3,
    colorModel: 'Indexed color',
  })
}

function readUInt24LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16)
}

function parseWebp(buffer) {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    throw httpError('The WebP header is incomplete or invalid', 400)
  }
  const chunkType = buffer.toString('ascii', 12, 16)
  let width
  let height
  let colorModel = 'RGBA'
  if (chunkType === 'VP8X' && buffer.length >= 30) {
    width = readUInt24LE(buffer, 24) + 1
    height = readUInt24LE(buffer, 27) + 1
    if ((buffer[20] & 0x10) === 0) colorModel = 'RGB'
  } else if (chunkType === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
    const dimensions = buffer.readUInt32LE(21)
    width = (dimensions & 0x3fff) + 1
    height = ((dimensions >>> 14) & 0x3fff) + 1
  } else if (chunkType === 'VP8 ' && buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
    width = buffer.readUInt16LE(26) & 0x3fff
    height = buffer.readUInt16LE(28) & 0x3fff
    colorModel = 'YCbCr'
  } else {
    throw httpError('This WebP encoding is not supported', 400)
  }
  return checkedMetadata({
    format: 'WebP',
    extension: 'webp',
    mimeType: 'image/webp',
    width,
    height,
    bitDepth: 8,
    channels: colorModel === 'RGB' || colorModel === 'YCbCr' ? 3 : 4,
    colorModel,
  })
}

function parseBmp(buffer) {
  if (buffer.length < 54 || buffer.toString('ascii', 0, 2) !== 'BM' || buffer.readUInt32LE(14) < 40) {
    throw httpError('The BMP header is incomplete or invalid', 400)
  }
  const bitDepth = buffer.readUInt16LE(28)
  return checkedMetadata({
    format: 'BMP',
    extension: 'bmp',
    mimeType: 'image/bmp',
    width: Math.abs(buffer.readInt32LE(18)),
    height: Math.abs(buffer.readInt32LE(22)),
    bitDepth,
    channels: bitDepth >= 24 ? 3 : 1,
    colorModel: bitDepth >= 24 ? 'RGB' : 'Indexed color',
  })
}

function parseImageMetadata(buffer) {
  if (buffer.length === 0 || buffer.length > maximumImageSize) {
    throw httpError('Images must be between 1 byte and 20 MB', 413)
  }
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') return parsePng(buffer)
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8) return parseJpeg(buffer)
  if (buffer.length >= 6 && buffer.toString('ascii', 0, 3) === 'GIF') return parseGif(buffer)
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF') return parseWebp(buffer)
  if (buffer.length >= 2 && buffer.toString('ascii', 0, 2) === 'BM') return parseBmp(buffer)
  throw httpError('Unsupported image. Upload a PNG, JPEG, GIF, WebP, or BMP file.', 415)
}

async function readImageBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumImageSize) {
      throw httpError('Images cannot be larger than 20 MB', 413)
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

function storageFileName(id, name, extension) {
  const encodedName = Buffer.from(name, 'utf8').toString('base64url')
  return `${id}-${encodedName}.${extension}`
}

function createImageEntry(id, name, metadata, size, updatedAt, fileName) {
  return {
    id,
    name,
    size,
    updatedAt,
    fileName,
    ...metadata,
  }
}

function imageFromBuffer(name, buffer, id = randomUUID()) {
  const safeName = safeImageName(name)
  const metadata = parseImageMetadata(buffer)
  const fileName = storageFileName(id, safeName, metadata.extension)
  return {
    filePath: path.join(imageDirectory, fileName),
    entry: createImageEntry(id, safeName, metadata, buffer.length, new Date().toISOString(), fileName),
    buffer,
  }
}

async function storeImage(name, buffer) {
  const image = imageFromBuffer(name, buffer)
  await writeFile(image.filePath, image.buffer, { flag: 'wx' })
  images.set(image.entry.id, image.entry)
  return image.entry
}

async function loadStoredImages() {
  const entries = await readdir(imageDirectory, { withFileTypes: true })
  const imageFilePattern = /^([0-9a-f-]{36})-([a-z0-9_-]+)\.(png|jpg|gif|webp|bmp)$/i
  for (const file of entries) {
    if (!file.isFile()) continue
    const match = file.name.match(imageFilePattern)
    if (!match) continue
    const name = safeImageName(Buffer.from(match[2], 'base64url').toString('utf8'))
    const buffer = await readFile(path.join(imageDirectory, file.name))
    const metadata = parseImageMetadata(buffer)
    const fileStats = await stat(path.join(imageDirectory, file.name))
    images.set(match[1], createImageEntry(
      match[1],
      name,
      metadata,
      buffer.length,
      fileStats.mtime.toISOString(),
      file.name,
    ))
  }
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length, 0)
  typeBuffer.copy(chunk, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, data.length + 8)), data.length + 8)
  return chunk
}

function createDemoPng() {
  const width = 640
  const height = 360
  const stride = width * 4 + 1
  const pixels = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    pixels[row] = 0
    for (let x = 0; x < width; x += 1) {
      const pixel = row + 1 + x * 4
      const skyBlend = y / height
      let red = Math.round(88 + skyBlend * 78)
      let green = Math.round(155 + skyBlend * 59)
      let blue = Math.round(208 + skyBlend * 35)
      const backRidge = 194 - Math.abs(x - 205) * 0.43
      const frontRidge = 229 - Math.abs(x - 470) * 0.38
      if (y >= backRidge) [red, green, blue] = [76, 119, 137]
      if (y >= frontRidge) [red, green, blue] = [48, 82, 105]
      if (y >= 264) {
        const reflection = Math.abs(x - 475) < 5 + Math.floor((y - 264) / 18)
        ;[red, green, blue] = reflection ? [196, 184, 145] : [45, 114, 139]
      }
      if (Math.hypot(x - 500, y - 88) < 31 && y < backRidge) [red, green, blue] = [255, 215, 132]
      pixels[pixel] = red
      pixels[pixel + 1] = green
      pixels[pixel + 2] = blue
      pixels[pixel + 3] = 255
    }
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

async function ensureDemoImage() {
  if (images.has(demoImageId)) return
  const image = imageFromBuffer('sample-landscape.png', createDemoPng(), demoImageId)
  await writeFile(image.filePath, image.buffer, { flag: 'wx' })
  images.set(demoImageId, image.entry)
}

async function uploadImage(request, response, requestUrl) {
  const name = safeImageName(requestUrl.searchParams.get('name'))
  const buffer = await readImageBody(request)
  const image = await storeImage(name, buffer)
  sendJson(response, 201, imageSummary(image))
  console.log(`[Image] Stored ${image.name} (${image.size} bytes, ${image.width}x${image.height})`)
}

function findImage(id) {
  const image = images.get(id)
  if (!image) throw httpError('Image not found', 404)
  return image
}

async function sendImage(response, image, asDownload) {
  const fileStats = await stat(path.join(imageDirectory, image.fileName))
  response.writeHead(200, {
    'Content-Type': image.mimeType,
    'Content-Length': fileStats.size,
    'Cache-Control': 'private, max-age=60',
    ...(asDownload ? {
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(image.name)}`,
    } : {}),
  })
  await pipeline(createReadStream(path.join(imageDirectory, image.fileName)), response)
}

async function deleteImage(response, image) {
  await rm(path.join(imageDirectory, image.fileName))
  images.delete(image.id)
  sendJson(response, 200, { id: image.id, deleted: true })
}

async function handleRequest(request, response) {
  try {
    const requestUrl = new URL(request.url, 'http://localhost')
    const pathname = requestUrl.pathname
    const staticPage = staticPages.get(pathname)
    if (staticPage) {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      response.writeHead(200, {
        'Content-Type': staticPage.type,
        'Cache-Control': 'no-cache',
      })
      response.end(await readFile(staticPage.file))
      return
    }

    if (pathname === '/api/images' && request.method === 'GET') {
      const imageList = [...images.values()]
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map(imageSummary)
      sendJson(response, 200, { images: imageList })
      return
    }
    if (pathname === '/api/images' && request.method === 'POST') {
      await uploadImage(request, response, requestUrl)
      return
    }

    const imageMatch = pathname.match(/^\/api\/images\/([0-9a-f-]{36})(?:\/(preview|download))?$/i)
    if (imageMatch) {
      const image = findImage(imageMatch[1])
      if (request.method === 'GET' && imageMatch[2] === 'preview') {
        await sendImage(response, image, false)
        return
      }
      if (request.method === 'GET' && imageMatch[2] === 'download') {
        await sendImage(response, image, true)
        return
      }
      if (request.method === 'GET' && !imageMatch[2]) {
        sendJson(response, 200, imageSummary(image))
        return
      }
      if (request.method === 'DELETE' && !imageMatch[2]) {
        await deleteImage(response, image)
        return
      }
    }

    sendJson(response, 404, { error: 'Route not found' })
  } catch (error) {
    if (response.destroyed || response.headersSent) return
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : error.code === 'ENOENT' ? 404 : 500
    if (statusCode === 500) console.error(error)
    sendJson(response, statusCode, {
      error: statusCode === 500 ? 'Image server error' : statusCode === 404 ? 'Image not found' : error.message,
    })
  }
}

export function createImageProcessingServer() {
  return createServer((request, response) => {
    void handleRequest(request, response)
  })
}

export function startImageProcessingServer() {
  const port = Number(process.env.PORT ?? 3009)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('PORT must be an integer between 1 and 65535')
  }

  const server = createImageProcessingServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`Image processing dashboard listening at http://localhost:${port}`)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await mkdir(imageDirectory, { recursive: true })
  await loadStoredImages()
  await ensureDemoImage()
  startImageProcessingServer()
}

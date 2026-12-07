import os from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function getSystemInfo() {
  return {
    operatingSystem: `${os.type()} ${os.release()}`,
    platform: os.platform(),
    architecture: os.arch(),
    nodeVersion: process.version,
    logicalCores: os.cpus().length,
    totalMemoryMB: Math.round(os.totalmem() / 1024 / 1024),
    freeMemoryMB: Math.round(os.freemem() / 1024 / 1024),
    uptimeMinutes: Math.floor(os.uptime() / 60),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log('Node.js system information')
  for (const [label, value] of Object.entries(getSystemInfo())) {
    console.log(`${label}: ${value}`)
  }
}

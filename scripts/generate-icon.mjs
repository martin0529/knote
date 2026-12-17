import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const buildDir = path.resolve(__dirname, '..', 'build')

// Pure-Node PNG + ICO encoder for crisp GoodNotes-inspired LectureNote app icon
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4)

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    const idx = (y * size + x) * 4
    if (a === 255) {
      rgba[idx] = r
      rgba[idx + 1] = g
      rgba[idx + 2] = b
      rgba[idx + 3] = 255
    } else {
      const alpha = a / 255
      const inv = 1 - alpha
      rgba[idx] = Math.round(r * alpha + rgba[idx] * inv)
      rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv)
      rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv)
      rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv))
    }
  }

  const inRoundedRect = (px, py, rx, ry, rw, rh, rad) => {
    const cx = Math.max(rx + rad, Math.min(rx + rw - rad, px))
    const cy = Math.max(ry + rad, Math.min(ry + rh - rad, py))
    const dx = px - cx
    const dy = py - cy
    return dx * dx + dy * dy <= rad * rad
  }

  const pad = size * 0.06
  const rad = size * 0.22

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size

      // 1. Deep Navy Rounded App Tile (#1b2e4b -> #13233d gradient)
      if (!inRoundedRect(x, y, pad, pad, size - pad * 2, size - pad * 2, rad)) continue
      const gr = Math.round(27 - ny * 8)
      const gg = Math.round(46 - ny * 10)
      const gb = Math.round(75 - ny * 12)
      setPx(x, y, gr, gg, gb, 255)

      // 2. Crisp White Notebook / Slide Sheet inside
      if (inRoundedRect(x, y, size * 0.21, size * 0.18, size * 0.58, size * 0.64, size * 0.06)) {
        setPx(x, y, 252, 253, 255, 255)

        // Subtle Cobalt Header Bar on Slide
        if (ny >= 0.23 && ny <= 0.31 && nx >= 0.27 && nx <= 0.72) {
          setPx(x, y, 10, 124, 255, 255)
        }
        // Highlighted Yellow Line (GoodNotes signature pastel yellow)
        if (ny >= 0.40 && ny <= 0.49 && nx >= 0.27 && nx <= 0.66) {
          setPx(x, y, 255, 236, 92, 255)
        }
        // Dark Text Bars
        if (ny >= 0.43 && ny <= 0.46 && nx >= 0.29 && nx <= 0.63) {
          setPx(x, y, 28, 36, 48, 255)
        }
        if (ny >= 0.56 && ny <= 0.59 && nx >= 0.27 && nx <= 0.70) {
          setPx(x, y, 100, 116, 139, 255)
        }
        if (ny >= 0.65 && ny <= 0.68 && nx >= 0.27 && nx <= 0.58) {
          setPx(x, y, 100, 116, 139, 255)
        }
      }

      // 3. Cobalt Blue Pen / Ribbon Accent Dot at bottom-right
      const dx = nx - 0.73
      const dy = ny - 0.73
      if (dx * dx + dy * dy <= 0.11 * 0.11) {
        setPx(x, y, 10, 124, 255, 255)
        if (dx * dx + dy * dy <= 0.045 * 0.045) {
          setPx(x, y, 255, 255, 255, 255)
        }
      }
    }
  }

  // Filter rows (0 = None)
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const idat = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

function buildIco(sizes) {
  const pngs = sizes.map((s) => ({ size: s, data: renderIconPng(s) }))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // ICO
  header.writeUInt16LE(pngs.length, 4)

  const dirEntries = []
  let offset = 6 + pngs.length * 16
  for (const item of pngs) {
    const entry = Buffer.alloc(16)
    entry[0] = item.size >= 256 ? 0 : item.size
    entry[1] = item.size >= 256 ? 0 : item.size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(item.data.length, 8)
    entry.writeUInt32LE(offset, 12)
    dirEntries.push(entry)
    offset += item.data.length
  }

  return Buffer.concat([header, ...dirEntries, ...pngs.map((p) => p.data)])
}

fs.mkdirSync(buildDir, { recursive: true })
const icoBuf = buildIco([16, 32, 48, 256])
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf)
fs.writeFileSync(path.join(buildDir, 'icon.png'), renderIconPng(256))
console.log(`Generated build/icon.ico (${icoBuf.length} bytes) & build/icon.png`)

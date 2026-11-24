// Genera resources/icon.png (512 px) y resources/icon.ico (16–256 px) a partir de resources/icon.svg,
// renderizando el SVG con el propio Electron (sin dependencias extra).
// Uso: npm run icon
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const BUILD = join(__dirname, '..', 'resources')
const SIZES = [16, 24, 32, 48, 64, 128, 256]

/** ICO con imágenes PNG embebidas (formato admitido desde Windows Vista). */
function toIco(pngs) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  const dir = Buffer.alloc(16 * pngs.length)
  let offset = 6 + dir.length
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16
    dir.writeUInt8(size >= 256 ? 0 : size, o)
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1)
    dir.writeUInt8(0, o + 2)
    dir.writeUInt8(0, o + 3)
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(data.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += data.length
  })
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)])
}

async function renderSvg(svg, size) {
  const win = new BrowserWindow({
    show: false,
    width: size,
    height: size,
    useContentSize: true,
    frame: false,
    transparent: true,
    paintWhenInitiallyHidden: true,
  })
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  await new Promise((r) => setTimeout(r, 300))
  const img = await win.webContents.capturePage()
  win.destroy()
  return img
}

// Por si Electron no llega a pintar: nunca quedarse colgado.
setTimeout(() => {
  console.error('No se ha podido generar el icono (tiempo agotado)')
  process.exit(1)
}, 30_000).unref()

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const svg = readFileSync(join(BUILD, 'icon.svg'), 'utf8')
  const big = await renderSvg(svg, 512)
  if (big.isEmpty()) throw new Error('captura vacía')
  const master = big.resize({ width: 512, height: 512, quality: 'best' })
  writeFileSync(join(BUILD, 'icon.png'), master.toPNG())
  const pngs = SIZES.map((size) => ({ size, data: master.resize({ width: size, height: size, quality: 'best' }).toPNG() }))
  writeFileSync(join(BUILD, 'icon.ico'), toIco(pngs))
  console.log(`Iconos generados en ${BUILD}`)
  process.exit(0)
}).catch((e) => {
  console.error(e)
  process.exit(1)
})
// Modo local de pruebas: arranca la app (npm run dev) con un Dropbox simulado hecho con los
// ficheros de samples/, sin conexión y sin tocar el Dropbox real ni los datos normales de la app.
//
//   npm run dev:local            → conserva lo que la app recuerde de la vez anterior
//   npm run dev:local -- --reset → empieza de cero (como si nunca se hubiera abierto el libro)
//
// Qué va a dónde (dentro de .local-dropbox/, ignorada por git):
//   samples/*.epub|mobi|…  → dropbox/Apps/Books/
//   samples/books.*        → dropbox/Apps/Books/.Moon+/
//   samples/*.po|*.an      → dropbox/Apps/Books/.Moon+/Cache/
// Se conserva la fecha de modificación de cada fichero: para la app es la fecha en que Moon+ lo
// subió, y decide con ella si la posición del móvil es más reciente que la del PC.
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const SAMPLES = join(ROOT, 'samples')
const BASE = join(ROOT, '.local-dropbox')
const DROPBOX = join(BASE, 'dropbox')
const BOOKS = join(DROPBOX, 'Apps', 'Books')
const MOON = join(BOOKS, '.Moon+')
const CACHE = join(MOON, 'Cache')
const USER_DATA = join(BASE, 'userdata')
const BOOK_EXT = /\.(epub|mobi|azw3?|fb2|fbz|cbz|pdf)$/i

if (!existsSync(SAMPLES)) {
  console.error('No existe la carpeta samples/. Copia ahí el libro y sus ficheros .po/.an de Moon+.')
  process.exit(1)
}
if (process.argv.includes('--reset')) rmSync(BASE, { recursive: true, force: true })

// El Dropbox simulado se rehace siempre desde samples/ (así refleja lo último que copies ahí).
rmSync(DROPBOX, { recursive: true, force: true })
for (const d of [CACHE, USER_DATA]) mkdirSync(d, { recursive: true })

const copy = (name, dir) => {
  const from = join(SAMPLES, name)
  const to = join(dir, name)
  copyFileSync(from, to)
  const { atime, mtime } = statSync(from)
  utimesSync(to, atime, mtime)
  console.log(`  ${name}  (modificado ${mtime.toLocaleString('es-ES')})`)
}
console.log('Dropbox simulado desde samples/:')
for (const name of readdirSync(SAMPLES)) {
  if (BOOK_EXT.test(name)) copy(name, BOOKS)
  else if (/^books\./i.test(name) || name === 'covers.id') copy(name, MOON)
  else if (/\.(po|an)$/i.test(name)) copy(name, CACHE)
}
console.log(`Datos de la app en ${USER_DATA}\n`)

const child = spawn('npx', ['electron-vite', 'dev'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, MYREADER_FAKE_DROPBOX: DROPBOX, MYREADER_USER_DATA: USER_DATA },
})
child.on('exit', (code) => process.exit(code ?? 0))

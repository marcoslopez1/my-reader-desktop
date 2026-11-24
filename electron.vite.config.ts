import { cpSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = {
  '@core': resolve(__dirname, 'src/core'),
  '@shared': resolve(__dirname, 'src/shared'),
}

/**
 * foliate-js (pdf.js) carga el worker, los CMaps y las fuentes de pdf.js con
 * `new URL('vendor/pdfjs/...', import.meta.url)`, que Vite no puede empaquetar. Se copian junto a
 * los chunks del renderer (`out/renderer/assets/`) para que los PDF funcionen en producción.
 */
function copyPdfjsVendor(): Plugin {
  return {
    name: 'copy-pdfjs-vendor',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir ?? resolve(__dirname, 'out/renderer')
      cpSync(resolve(__dirname, 'node_modules/foliate-js/vendor/pdfjs'), resolve(outDir, 'assets/vendor/pdfjs'), {
        recursive: true,
      })
    },
  }
}

/**
 * Vite convierte `new URL(`vendor/pdfjs/${path}`, import.meta.url)` (plantilla dinámica) en un
 * `import.meta.glob` que no encuentra nada y rompe los PDF (`.glob is not a function`). Se reescribe
 * como concatenación, que Vite deja intacta, y la URL se resuelve en tiempo de ejecución.
 */
function keepPdfjsRuntimeUrl(): Plugin {
  return {
    name: 'keep-pdfjs-runtime-url',
    enforce: 'pre',
    transform(code, id) {
      if (!/foliate-js[\\/]pdf\.js$/.test(id.split('?')[0]!)) return null
      const out = code.replace('new URL(`vendor/pdfjs/${path}`, import.meta.url)', "new URL('vendor/pdfjs/' + path, import.meta.url)")
      if (out === code) this.warn('foliate-js/pdf.js ha cambiado: revisa keepPdfjsRuntimeUrl')
      return { code: out, map: null }
    },
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    // DROPBOX_APP_KEY (de .env o del entorno al compilar) se sustituye en
    // `import.meta.env.DROPBOX_APP_KEY` solo en el proceso principal. Es la App key pública
    // de una app PKCE; el App secret no se usa. Prefijo exacto para no exponer otras DROPBOX_*.
    envPrefix: ['MAIN_VITE_', 'VITE_', 'DROPBOX_APP_KEY'],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: {
      rollupOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), keepPdfjsRuntimeUrl(), copyPdfjsVendor()],
    resolve: { alias },
    build: {
      rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') },
    },
  },
})

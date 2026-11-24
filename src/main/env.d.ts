/**
 * Variables que electron-vite sustituye en tiempo de compilación en el proceso principal
 * (ver `envPrefix` en electron.vite.config.ts).
 */
interface ImportMetaEnv {
  readonly DROPBOX_APP_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

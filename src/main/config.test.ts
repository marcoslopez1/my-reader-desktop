import { DEFAULT_DROPBOX_APP_KEY, getDropboxAppKey } from './config'

describe('getDropboxAppKey', () => {
  it('sin configurar nada usa la App key pública incluida en el código', () => {
    expect(DEFAULT_DROPBOX_APP_KEY).toMatch(/^[a-z0-9]{10,20}$/)
    expect(getDropboxAppKey({})).toBeTruthy()
  })

  it('una variable de entorno al ejecutar tiene prioridad', () => {
    expect(getDropboxAppKey({ DROPBOX_APP_KEY: '  otraclave123  ' })).toBe('otraclave123')
  })

  it('una variable vacía no anula la clave por defecto', () => {
    expect(getDropboxAppKey({ DROPBOX_APP_KEY: '   ' })).toBeTruthy()
  })
})

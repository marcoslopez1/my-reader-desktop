import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/api'

const api: Api = {
  auth: {
    getState: () => ipcRenderer.invoke('auth:getState'),
    signIn: () => ipcRenderer.invoke('auth:signIn'),
    signOut: () => ipcRenderer.invoke('auth:signOut'),
  },
  library: {
    list: () => ipcRenderer.invoke('library:list'),
    open: (path) => ipcRenderer.invoke('library:open', path),
    openLocal: () => ipcRenderer.invoke('library:openLocal'),
    openPath: (path) => ipcRenderer.invoke('library:openPath', path),
  },
  dropbox: {
    listFolder: (path, options) => ipcRenderer.invoke('dropbox:listFolder', path, options),
  },
  annotations: {
    listAll: () => ipcRenderer.invoke('annotations:listAll'),
  },
  sync: {
    getPosition: (bookFilename) => ipcRenderer.invoke('sync:getPosition', bookFilename),
    getLocalPosition: (bookPath) => ipcRenderer.invoke('sync:getLocalPosition', bookPath),
    getAnnotations: (bookFilename) => ipcRenderer.invoke('sync:getAnnotations', bookFilename),
    getLocalAnnotations: (bookPath) => ipcRenderer.invoke('sync:getLocalAnnotations', bookPath),
  },
}

contextBridge.exposeInMainWorld('api', api)

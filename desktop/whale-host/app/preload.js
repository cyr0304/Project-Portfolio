'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktopWhale', {
  onHitTest: (callback) => {
    if (typeof callback !== 'function') return () => {}
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('hit-test', listener)
    return () => ipcRenderer.removeListener('hit-test', listener)
  },
  hitTestResult: (id, hit) => ipcRenderer.send('hit-test-result', { id, hit: !!hit }),
  setInteractive: (interactive) => ipcRenderer.send('set-interactive', !!interactive),
  setPointerDown: (down) => ipcRenderer.send('pointer-state', !!down),
  reportBounds: (rect) => ipcRenderer.send('widget-bounds', rect),
  log: (message) => ipcRenderer.send('renderer-log', String(message || '')),
})

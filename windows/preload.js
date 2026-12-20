// Permite à página pedir para trazer a janela para a frente quando se clica num aviso.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nexoDesktop', { mostrar: () => ipcRenderer.send('mostrar') });

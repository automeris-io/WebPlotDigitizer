// Runs in an isolated, sandboxed context: exposes only what the page needs
// from the main process instead of giving the page Node.js access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wpdDesktop', {
    exit: () => ipcRenderer.send('app_exit'),
});

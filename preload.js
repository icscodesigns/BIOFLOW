'use strict';
/* Puente mínimo y tipado entre la página y el proceso principal. La página no
   tiene acceso a Node ni a rutas arbitrarias: sólo a estas funciones. */
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('desktop', {
  getConfig: call('bf:getConfig'),
  read: call('bf:read'),
  write: call('bf:write'),
  pickCreate: call('bf:pickCreate'),
  pickOpen: call('bf:pickOpen'),
  unlink: call('bf:unlink'),
  saveBytes: call('bf:saveBytes'),
  exportPdf: call('bf:exportPdf'),
  openPath: call('bf:openPath'),
  showInFolder: call('bf:showInFolder'),
  appInfo: call('bf:appInfo'),
  closeAck: call('bf:closeAck'),
  closeConfirm: call('bf:closeConfirm'),
  onCloseRequest: (fn) => {
    if (typeof fn !== 'function') return () => {};
    const h = () => { try { fn(); } catch (_) { /* la página decide */ } };
    ipcRenderer.on('bf:closeRequest', h);
    return () => ipcRenderer.removeListener('bf:closeRequest', h);
  },
  updater: {
    check: call('bf:updCheck'),
    state: call('bf:updState'),
    install: call('bf:updInstall'),
    onChange: (fn) => {
      if (typeof fn !== 'function') return () => {};
      const h = (_e, s) => { try { fn(s); } catch (_) { /* la página decide */ } };
      ipcRenderer.on('bf:update', h);
      return () => ipcRenderer.removeListener('bf:update', h);
    }
  }
});

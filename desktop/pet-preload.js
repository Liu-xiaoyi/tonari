/* =========================================================
   桌宠窗口 preload：window.PETDESK
   ========================================================= */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const eventFns = [];
const configFns = [];
const sayFns = [];
ipcRenderer.on('pet:event', function (e, d) { eventFns.forEach(function (fn) { try { fn(d); } catch (err) {} }); });
ipcRenderer.on('pet:config', function (e, c) { configFns.forEach(function (fn) { try { fn(c); } catch (err) {} }); });
ipcRenderer.on('pet:say-now', function () { sayFns.forEach(function (fn) { try { fn(); } catch (err) {} }); });

contextBridge.exposeInMainWorld('PETDESK', {
  get: function () { return ipcRenderer.sendSync('pet:get'); },
  pos: function () { return ipcRenderer.sendSync('pet:pos'); },
  interactive: function (on) { ipcRenderer.send('pet:interactive', !!on); },
  move: function (x, y) { ipcRenderer.send('pet:move', { x: x, y: y }); },
  savePos: function () { ipcRenderer.send('pet:savepos'); },
  menu: function () { ipcRenderer.send('pet:menu'); },
  openMain: function () { ipcRenderer.send('pet:open-main'); },
  onEvent: function (fn) { if (typeof fn === 'function') eventFns.push(fn); },
  onConfig: function (fn) { if (typeof fn === 'function') configFns.push(fn); },
  onSayNow: function (fn) { if (typeof fn === 'function') sayFns.push(fn); }
});

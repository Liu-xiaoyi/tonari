/* =========================================================
   桌面端 preload：把主进程能力安全地暴露成 window.WBDESKTOP
   （网页里没有这个对象；所有调用都用 window.WBDESKTOP 判空）
   ========================================================= */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let init = {};
try { init = ipcRenderer.sendSync('wb:init') || {}; } catch (e) { init = {}; }

const configFns = [];
ipcRenderer.on('desktop:config', function (e, cfg) {
  configFns.forEach(function (fn) { try { fn(cfg); } catch (err) {} });
});
const cmdFns = [];
ipcRenderer.on('desktop:command', function (e, cmd) {
  cmdFns.forEach(function (fn) { try { fn(cmd); } catch (err) {} });
});

contextBridge.exposeInMainWorld('WBDESKTOP', {
  isDesktop: true,
  version: init.version || '',
  bridgeUrl: init.bridgeUrl || '',
  appRoot: init.appRoot || '',
  userData: init.userData || '',
  platform: init.platform || process.platform,
  init: init,

  /* 桌宠 */
  pet: {
    get: function () { return ipcRenderer.sendSync('pet:get'); },
    set: function (patch) { return ipcRenderer.invoke('pet:set', patch || {}); },
    event: function (type, payload) {
      ipcRenderer.send('pet:event', Object.assign({ type: type }, payload || {}));
    },
    notify: function (title, body) { ipcRenderer.send('pet:event', { type: 'notify', title: title, body: body }); },
    aiSay: function () { ipcRenderer.send('pet:ai-say'); },
    onAiRequest: function (fn) { if (typeof fn === 'function') ipcRenderer.on('pet:ai-request', function () { try { fn(); } catch (e) {} }); }
  },

  /* 工作区（内置桥接的根目录） */
  workspace: {
    info: function () { return ipcRenderer.sendSync('workspace:info'); },
    setRoot: function (dir, opts) { return ipcRenderer.invoke('workspace:setRoot', dir, opts || {}); },
    pickFolder: function (opts) { return ipcRenderer.invoke('workspace:pickFolder', opts || {}); },
    openFolder: function () { return ipcRenderer.invoke('workspace:openFolder'); }
  },

  /* 0.29：伙伴区（局域网房间） */
  party: (function () {
    /* 0.30：sync 探测主进程是否已支持伙伴区（旧主进程没有这个监听 → 返回 undefined） */
    let alive = false;
    try { alive = ipcRenderer.sendSync('party:ping') === true; } catch (e) { alive = false; }
    const party = {
    hostStart: function (opts) { return ipcRenderer.invoke('party:hostStart', opts || {}); },
    hostStop: function () { return ipcRenderer.invoke('party:hostStop'); },
    status: function () { return ipcRenderer.invoke('party:status'); },
    discover: function (opts) { return ipcRenderer.invoke('party:discover', opts || {}); },
    lanAddrs: function () { return ipcRenderer.invoke('party:lanAddrs'); },
    available: alive
  };
    return party;
  })(),

  /* 桌面设置 */
  desktop: {
    set: function (patch) { return ipcRenderer.invoke('desktop:set', patch || {}); },
    setShortcut: function (acc) { return ipcRenderer.invoke('desktop:setShortcut', acc); }
  },
  app: {
    info: function () { return ipcRenderer.sendSync('app:info'); },
    setAutoLaunch: function (on) { return ipcRenderer.invoke('app:setAutoLaunch', !!on); },
    openData: function () { return ipcRenderer.invoke('app:openData'); },
    /* 0.32：桌面配置读写 / 数据目录迁移 / 重启 */
    getConfig: function () { return ipcRenderer.invoke('app:getConfig'); },
    setConfig: function (patch) { return ipcRenderer.invoke('app:setConfig', patch || {}); },
    dataInfo: function () { return ipcRenderer.invoke('app:dataInfo'); },
    pickDataDir: function () { return ipcRenderer.invoke('app:pickDataDir'); },
    setDataDir: function (dir, opts) { return ipcRenderer.invoke('app:setDataDir', dir || '', opts || {}); },
    relaunch: function () { return ipcRenderer.invoke('app:relaunch'); },
    openExternal: function (url) { return ipcRenderer.invoke('app:openExternal', url); },
    /* 0.25：把预览里的文件（html / md / 代码）写成临时文件，用系统默认浏览器在新标签页打开 */
    openPreviewTab: function (payload) { return ipcRenderer.invoke('preview:open-tab', payload || {}); },
    quit: function () { ipcRenderer.send('app:quit'); }
  },

  notify: function (title, body) { ipcRenderer.send('notify:show', { title: title, body: body }); },
  showItem: function (p) { ipcRenderer.send('shell:show-item', p); },
  onConfig: function (fn) { if (typeof fn === 'function') configFns.push(fn); },
  onCommand: function (fn) { if (typeof fn === 'function') cmdFns.push(fn); },
  win: {
    minimize: function () { ipcRenderer.send('win:min'); },
    toggleMax: function () { ipcRenderer.send('win:max'); },
    close: function () { ipcRenderer.send('win:close'); }
  }
});

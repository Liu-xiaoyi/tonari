/* =========================================================
   Tonari · 桌面端主进程（Electron）
   - 内置静态服务 + 内置本地桥接（node-bridge.js，不用装 Python）
   - 托盘 / 全局快捷键 / 开机自启 / 关闭到托盘 / 系统通知 / 窗口位置记忆
   - 桌宠独立透明窗口（桌宠与主窗口同生共死，位置与形象记住）
   ========================================================= */
'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, Notification, globalShortcut, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { createBridge } = require('./node-bridge.js');
const { PartyRoom, discover, lanAddrs } = require('./party-server.js');
const { migrateLegacyData } = require('./migrate.js');
const { makeIconPng } = require('./png.js');
const dataDirUtil = require('./data-dir.js');
const { buildContextMenuTemplate } = require('./context-menu.js');

/* 打包后（electron-builder）：前端在 resources/app（extraResources），本文件与桥接也在 resources/app；开发时取桌面端上一级 */
const APP_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.resolve(__dirname, '..');
/* 0.32：数据目录可迁移 —— 在 ready / 单实例锁之前读取默认目录里的指针（data-location.json），把 userData 指到用户选的位置 */
const DEFAULT_USER_DATA = app.getPath('userData');
let DATA_DIR_CUSTOM = false;
try {
  const hasArgOverride = process.argv.some((a) => /^--user-data-dir(=|$)/.test(String(a)));
  if (!hasArgOverride) {
    const target = dataDirUtil.readPointer(DEFAULT_USER_DATA);
    if (target && path.resolve(target) !== path.resolve(DEFAULT_USER_DATA) && fs.existsSync(target)) {
      app.setPath('userData', target);
      DATA_DIR_CUSTOM = true;
    }
  }
} catch (e) { console.error('[desktop] data dir override failed:', e); }
const APP_VERSION = '0.35.0';
const APP_NAME = 'Tonari';
const PET_W = 480, PET_H = 330;   // 桌宠窗口基准尺寸（scale=1）；0.23.1 起宽 480（高度仍 330）：16:9 源视频等比高度铺满后显示帧 x 9.1%–90.9%，所有动作/气泡完整可见

let cfg = {
  win: { w: 1360, h: 860, x: null, y: null, maximized: false },
  desktop: { closeToTray: true, autoLaunch: false, shortcut: 'CommandOrControl+Alt+W' },
  pet: { enabled: true, char: 'orange', scale: 1, opacity: 1, topMost: true, idleTalk: true, locked: false, x: null, y: null },
  workspaceRoot: ''
};
let mainWindow = null;
let petWin = null;
let tray = null;
let bridge = null;
let partyRoom = null;   /* 0.29：伙伴区房间（房主时由主进程持有，最小化到托盘也继续服务） */
let staticSrv = null;
let staticPort = 0;
let isQuitting = false;
let booting = true;   /* 0.24：启动迁移期间隐藏窗口关闭会触发 window-all-closed，先不退出 */
let trayHintShown = false;
let saveTimer = 0;
let iconImg = null;
let trayImg = null;

/* ---------------- 配置读写 ---------------- */
function cfgFile() { return path.join(app.getPath('userData'), 'desktop-config.json'); }
function loadCfg() {
  try {
    const raw = JSON.parse(fs.readFileSync(cfgFile(), 'utf8') || 'null');
    if (raw && typeof raw === 'object') {
      ['win', 'desktop', 'pet'].forEach((k) => {
        if (raw[k] && typeof raw[k] === 'object') Object.assign(cfg[k], raw[k]);
      });
      if (typeof raw.workspaceRoot === 'string' && raw.workspaceRoot.trim()) cfg.workspaceRoot = raw.workspaceRoot.trim();
    }
  } catch (e) {}
  if (!['orange', 'black', 'white', 'yuzu'].includes(cfg.pet.char)) cfg.pet.char = 'orange';
  cfg.pet.scale = Math.max(0.55, Math.min(1.6, Math.round((Number(cfg.pet.scale) || 1) * 20) / 20));
  cfg.pet.opacity = Math.max(0.4, Math.min(1, Number(cfg.pet.opacity) || 1));
  /* 0.23.1：桌宠窗口基准宽 240 → 480（角色在窗口里仍居中原位）。旧配置里的 x 是旧窗口左上角，
     为了让角色中心在屏幕上保持不动，旧 x 要左移 (480-240)*scale/2；只迁移一次。 */
  if (!cfg.pet.geoV2) {
    if (typeof cfg.pet.x === 'number' && isFinite(cfg.pet.x)) cfg.pet.x = Math.round(cfg.pet.x - (480 - 240) * cfg.pet.scale / 2);
    cfg.pet.geoV2 = true;
  }
  ['enabled', 'topMost', 'idleTalk', 'locked'].forEach((k) => { cfg.pet[k] = !!cfg.pet[k]; });
  cfg.desktop.closeToTray = cfg.desktop.closeToTray !== false;
  cfg.desktop.autoLaunch = !!cfg.desktop.autoLaunch;
  if (typeof cfg.desktop.shortcut !== 'string' || !cfg.desktop.shortcut) cfg.desktop.shortcut = 'CommandOrControl+Alt+W';
}
function saveCfg() {
  try { fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 2), 'utf8'); } catch (e) {}
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCfg, 250);
}

function defaultRoot() {
  /* 0.31：新用户用 Tonari Workspace；老用户已有「像素教室工作区」就继续用它，避免找不到原来的文件 */
  const docs = app.getPath('documents') || os.homedir();
  const legacy = path.join(docs, '像素教室工作区');
  try { if (fs.existsSync(legacy)) return legacy; } catch (e) {}
  return path.join(docs, 'Tonari Workspace');
}
function publicPet() {
  const p = Object.assign({}, cfg.pet);
  return p;
}
function publicState() {
  return {
    version: APP_VERSION,
    appName: APP_NAME,
    bridgeUrl: bridge ? ('http://127.0.0.1:' + bridge.port) : '',
    bridgeRoot: bridge ? bridge.root : '',
    bridgeShell: bridge ? bridge.shell : '',
    bridgePort: bridge ? bridge.port : 0,
    platform: process.platform,
    pet: publicPet(),
    desktop: {
      closeToTray: !!cfg.desktop.closeToTray,
      autoLaunch: !!cfg.desktop.autoLaunch,
      shortcut: cfg.desktop.shortcut || ''
    },
    userData: app.getPath('userData'),
    defaultUserData: DEFAULT_USER_DATA,
    dataCustom: DATA_DIR_CUSTOM,
    appRoot: APP_ROOT
  };
}
function desktopConfigPublic() {
  return {
    v: APP_VERSION,
    win: cfg.win,
    desktop: cfg.desktop,
    pet: cfg.pet,
    workspaceRoot: bridge ? bridge.root : (cfg.workspaceRoot || defaultRoot()),
    userData: app.getPath('userData'),
    defaultUserData: DEFAULT_USER_DATA,
    dataCustom: DATA_DIR_CUSTOM,
    appRoot: APP_ROOT,
    bridgeUrl: bridge ? ('http://127.0.0.1:' + bridge.port) : '',
    appName: APP_NAME
  };
}
function broadcastCfg() {
  const s = publicState();
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:config', s); } catch (e) {}
  try { if (petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:config', s.pet); } catch (e) {}
}

/* ---------------- 静态文件服务 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.map': 'application/json'
};
function startStatic() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        let rel = decodeURIComponent(u.pathname || '/');
        if (rel === '/' || rel === '') rel = '/index.html';
        const full = path.resolve(APP_ROOT, '.' + rel);
        const r = path.relative(APP_ROOT, full);
        if (r.startsWith('..') || path.isAbsolute(r)) { res.statusCode = 403; res.end('Forbidden'); return; }
        fs.stat(full, (err, st) => {
          if (err || !st.isFile()) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('Not found'); return; }
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME[path.extname(full).toLowerCase()] || 'application/octet-stream');
          res.setHeader('Content-Length', String(st.size));
          res.setHeader('Cache-Control', 'no-cache');
          fs.createReadStream(full).pipe(res);
        });
      } catch (e) { res.statusCode = 500; res.end('Error'); }
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { staticPort = srv.address().port; staticSrv = srv; resolve(staticPort); });
  });
}

/* ---------------- 主窗口 ---------------- */
function createMainWindow() {
  const w = Math.max(960, Math.min(4096, Number(cfg.win.w) || 1360));
  const h = Math.max(620, Math.min(2400, Number(cfg.win.h) || 860));
  const opts = {
    width: w, height: h,
    minWidth: 960, minHeight: 620,
    show: false,
    backgroundColor: '#090a14',
    title: APP_NAME,
    icon: iconImg,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  };
  if (Number.isFinite(cfg.win.x) && Number.isFinite(cfg.win.y)) { opts.x = cfg.win.x; opts.y = cfg.win.y; }
  mainWindow = new BrowserWindow(opts);
  try { mainWindow.setMenuBarVisibility(false); } catch (e) {}
  mainWindow.once('ready-to-show', () => {
    if (cfg.win.maximized) { try { mainWindow.maximize(); } catch (e) {} }
    mainWindow.show();
    mainWindow.focus();
  });
  /* 0.24：主窗口改用 file://（固定来源）。旧版用每次随机的 http 端口，「来源」每次都变 →
     localStorage / IndexedDB 按来源隔离，等于每重启一次都是全新数据（旧数据散落在各个旧端口里，由 migrate.js 合并回来） */
  mainWindow.loadFile(path.join(APP_ROOT, 'index.html'));

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      if (mainWindow.isMaximized() || mainWindow.isMinimized()) { cfg.win.maximized = mainWindow.isMaximized(); return; }
      const b = mainWindow.getBounds();
      cfg.win.w = b.width; cfg.win.h = b.height; cfg.win.x = b.x; cfg.win.y = b.y; cfg.win.maximized = false;
      scheduleSave();
    } catch (e) {}
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);
  mainWindow.on('maximize', () => { cfg.win.maximized = true; scheduleSave(); });
  mainWindow.on('unmaximize', () => { cfg.win.maximized = false; scheduleSave(); });
  mainWindow.on('close', (e) => {
    saveBounds();
    if (!isQuitting && cfg.desktop.closeToTray) {
      e.preventDefault();
      mainWindow.hide();
      if (!trayHintShown) {
        trayHintShown = true;
        showNotify(APP_NAME + ' 仍在后台', '窗口已收进系统托盘；点托盘图标可重新打开，右键可退出。');
      }
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^https?:\/\//i.test(u)) shell.openExternal(u);
    else if (/^http:\/\/127\.0\.0\.1:/i.test(u)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 720, backgroundColor: '#090a14' } };
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, u) => {
    try {
      const pu = new URL(u);
      if (pu.protocol === 'file:') {
        let f = decodeURIComponent(pu.pathname || '');
        if (process.platform === 'win32') f = f.replace(/^\/([A-Za-z]:)/, '$1');
        if (path.resolve(f).startsWith(path.resolve(APP_ROOT))) return;
      }
    } catch (err) {}
    e.preventDefault();
    if (/^https?:\/\//i.test(u)) shell.openExternal(u);
  });
}

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
function toggleMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) mainWindow.hide();
  else showMain();
}

/* ---------------- 通知 ---------------- */
function showNotify(title, body) {
  try {
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: String(title || APP_NAME), body: String(body || '').slice(0, 200), icon: iconImg, silent: false });
    n.on('click', () => showMain());
    n.show();
    return true;
  } catch (e) { return false; }
}

/* ---------------- 桌宠窗口 ---------------- */
function clampPetPos(x, y, w, h) {
  try {
    const disp = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
    const wa = disp.workArea;
    const nx = Math.max(wa.x - w + 88, Math.min(wa.x + wa.width - 88, x));
    const ny = Math.max(wa.y, Math.min(wa.y + wa.height - 64, y));
    return { x: Math.round(nx), y: Math.round(ny) };
  } catch (e) { return { x: Math.round(x), y: Math.round(y) }; }
}
function petPosVisible(x, y, w, h) {
  try {
    const cx = x + w / 2, cy = y + h / 2;
    return screen.getAllDisplays().some((d) => {
      const wa = d.workArea;
      return cx >= wa.x - 20 && cx <= wa.x + wa.width + 20 && cy >= wa.y - 20 && cy <= wa.y + wa.height + 20;
    });
  } catch (e) { return true; }
}
/* 跨平台：forward 选项只有 Windows / macOS 支持；Linux 下退化为「锁定穿透 / 未锁不穿透」 */
function setPetMouse(ignore, forward) {
  if (!petWin || petWin.isDestroyed()) return;
  try {
    if (process.platform === 'linux') petWin.setIgnoreMouseEvents(!!ignore);
    else petWin.setIgnoreMouseEvents(!!ignore, forward ? { forward: true } : {});
  } catch (e) {}
}
function createPetWindow() {
  if (petWin && !petWin.isDestroyed()) return petWin;
  const p = cfg.pet;
  const w = Math.round(PET_W * p.scale), h = Math.round(PET_H * p.scale);
  let x = p.x, y = p.y;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !petPosVisible(x, y, w, h)) {
    const wa = screen.getPrimaryDisplay().workArea;
    x = wa.x + wa.width - w - 18;
    y = wa.y + wa.height - h - 2;
    cfg.pet.x = null; cfg.pet.y = null; saveCfg();
  }
  const pos = clampPetPos(x, y, w, h);
  cfg.pet.x = pos.x; cfg.pet.y = pos.y;
  petWin = new BrowserWindow({
    width: w, height: h, x: pos.x, y: pos.y,
    frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: !!p.topMost, hasShadow: false, show: false,
    focusable: true, acceptFirstMouse: true, title: '桌宠',
    webPreferences: {
      preload: path.join(__dirname, 'pet-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false
    }
  });
  try { petWin.setAlwaysOnTop(!!p.topMost, 'screen-saver'); } catch (e) {}
  setPetMouse(true, !p.locked);
  petWin.loadFile(path.join(__dirname, 'pet.html'));
  petWin.once('ready-to-show', () => {
    if (!petWin || petWin.isDestroyed()) return;
    try { petWin.showInactive(); } catch (e) { try { petWin.show(); } catch (e2) {} }
    setTimeout(() => { try { applyPet(); } catch (e) {} }, 80);
  });
  petWin.on('closed', () => { petWin = null; });
  /* 尺寸守卫：DPI 变化 / 系统缩放等外部原因把窗口拉变形时，自动拉回 480×330×scale */
  let petFixTimer = 0;
  petWin.on('resize', () => {
    if (petFixTimer) clearTimeout(petFixTimer);
    petFixTimer = setTimeout(() => {
      petFixTimer = 0;
      if (!petWin || petWin.isDestroyed()) return;
      try {
        const p = cfg.pet;
        const w = Math.round(PET_W * p.scale), h = Math.round(PET_H * p.scale);
        const b = petWin.getBounds();
        if (Math.abs(b.width - w) > 2 || Math.abs(b.height - h) > 2) {
          const pos = clampPetPos(b.x, b.y, w, h);
          petWin.setBounds({ x: pos.x, y: pos.y, width: w, height: h });
        }
      } catch (e) {}
    }, 80);
  });
  return petWin;
}
function applyPet() {
  if (!petWin || petWin.isDestroyed()) return;
  const p = cfg.pet;
  try { petWin.setOpacity(Math.max(0.1, Math.min(1, p.opacity))); } catch (e) {}
  try { petWin.setAlwaysOnTop(!!p.topMost, 'screen-saver'); } catch (e) {}
  setPetMouse(true, !p.locked);
  const w = Math.round(PET_W * p.scale), h = Math.round(PET_H * p.scale);
  try {
    const b = petWin.getBounds();
    if (b.width !== w || b.height !== h) {
      const cx = b.x + b.width / 2, bottom = b.y + b.height;
      const pos = clampPetPos(cx - w / 2, bottom - h, w, h);
      petWin.setBounds({ x: pos.x, y: pos.y, width: w, height: h });
    }
  } catch (e) {}
  try { petWin.webContents.send('pet:config', publicPet()); } catch (e) {}
}
function updatePetConfig(patch) {
  patch = patch || {};
  // 只接受白名单字段（x / y 不通过设置面板改）
  const p = Object.assign({}, cfg.pet);
  if (patch.char !== undefined) p.char = ['orange', 'black', 'white', 'yuzu'].includes(patch.char) ? patch.char : p.char;
  if (patch.scale !== undefined) p.scale = Math.max(0.55, Math.min(1.6, Math.round((Number(patch.scale) || 1) * 20) / 20));
  if (patch.opacity !== undefined) p.opacity = Math.max(0.4, Math.min(1, Number(patch.opacity) || 1));
  ['enabled', 'topMost', 'idleTalk', 'locked'].forEach((k) => { if (patch[k] !== undefined) p[k] = !!patch[k]; });
  const wasEnabled = cfg.pet.enabled;
  const wasLocked = !!cfg.pet.locked;
  cfg.pet = p;
  saveCfg();
  /* 0.19.1：锁定（鼠标穿透）后桌宠本身不再响应右键，必须给一条明确的解除路径 */
  if (p.locked && !wasLocked) {
    showNotify('桌宠已锁定鼠标穿透', '解除方法：按 ' + PET_LOCK_ACC.replace('CommandOrControl', 'Ctrl') + ' 切换锁定；或右键任务栏托盘里的工作台图标（没看到就点任务栏右侧的 ^ 展开隐藏图标）→ 取消「桌宠鼠标穿透」；或打开工作台 → 设置 → 桌面与桌宠 关闭。');
  } else if (!p.locked && wasLocked) {
    showNotify('桌宠已解除锁定', '现在可以点它 / 拖它 / 右键它了。');
  }
  if (p.enabled && (!petWin || petWin.isDestroyed())) createPetWindow();
  else if (!p.enabled && petWin && !petWin.isDestroyed()) { try { petWin.destroy(); } catch (e) {} petWin = null; }
  else applyPet();
  refreshTray();
  broadcastCfg();
  return publicState();
}
function requestPetAi() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:ai-request');
    else if (petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:event', { type: 'say', text: '我在呢，有事就叫我。' });
  } catch (e) {}
}
const PET_LOCK_ACC = 'CommandOrControl+Alt+U';
/* 0.19.1：不依赖托盘的解锁后路——全局快捷键切换桌宠鼠标穿透（托盘图标可能被 Windows 11 收进 ^ 里） */
function registerPetLockShortcut() {
  try {
    if (globalShortcut.isRegistered(PET_LOCK_ACC)) return true;
    return globalShortcut.register(PET_LOCK_ACC, () => {
      const next = !cfg.pet.locked;
      updatePetConfig({ locked: next });
    });
  } catch (e) { return false; }
}
function petMenuTemplate() {
  const p = cfg.pet;
  const sizes = [['迷你', 0.55], ['小', 0.7], ['中', 1], ['大', 1.25], ['特大', 1.5]];
  return [
    { label: '打开工作台', click: () => showMain() },
    { label: '让大肥鱼用 AI 想句话…（调用一次模型）', click: () => requestPetAi() },
    { label: '随便说一句', click: () => { if (petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:say-now'); } },
    { type: 'separator' },
    {
      label: '大小', submenu: sizes.map(([nm, sc]) => ({
        label: nm, type: 'radio', checked: Math.abs(p.scale - sc) < 0.03, click: () => updatePetConfig({ scale: sc })
      }))
    },
    {
      label: '透明度', submenu: [1, 0.85, 0.7, 0.55].map((op) => ({
        label: Math.round(op * 100) + '%', type: 'radio', checked: Math.abs(p.opacity - op) < 0.03, click: () => updatePetConfig({ opacity: op })
      }))
    },
    { type: 'separator' },
    { label: '始终置顶', type: 'checkbox', checked: !!p.topMost, click: (mi) => updatePetConfig({ topMost: mi.checked }) },
    { label: '鼠标穿透（锁定，不能点它）', type: 'checkbox', checked: !!p.locked, click: (mi) => updatePetConfig({ locked: mi.checked }) },
    { label: '待机时偶尔说话', type: 'checkbox', checked: !!p.idleTalk, click: (mi) => updatePetConfig({ idleTalk: mi.checked }) },
    { type: 'separator' },
    { label: '隐藏桌宠', click: () => updatePetConfig({ enabled: false }) },
    { label: '退出', click: () => quitApp() }
  ];
}

/* ---------------- 托盘 / 菜单 / 快捷键 ---------------- */
function refreshTray() {
  if (!tray) return;
  const root = bridge ? bridge.root : '';
  const tip = APP_NAME + '\n本地桥接：已连接（' + (bridge ? '端口 ' + bridge.port : '') + '）\n工作区：' + root + (cfg.pet.locked ? '\n桌宠：鼠标穿透（已锁定；右键托盘或按 Ctrl+Alt+U 解除）' : '') + '\nCtrl+Alt+U：锁定 / 解锁桌宠';
  try { tray.setToolTip(tip); } catch (e) {}
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开工作台', click: () => showMain() },
    { label: '显示 / 隐藏桌宠（' + (cfg.pet.enabled ? '开' : '关') + '）', click: () => updatePetConfig({ enabled: !cfg.pet.enabled }) },
    { label: '桌宠鼠标穿透（锁定，取消勾选即解除）', type: 'checkbox', checked: !!cfg.pet.locked, accelerator: PET_LOCK_ACC, registerAccelerator: false, click: (mi) => updatePetConfig({ locked: mi.checked }) },
    { type: 'separator' },
    { label: '工作区：' + (root ? path.basename(root) || root : '（未设置）'), enabled: false },
    { label: '更换工作区文件夹…', click: () => pickWorkspaceFolder() },
    { label: '在资源管理器中打开工作区', click: () => { if (bridge) shell.openPath(bridge.root); } },
    { type: 'separator' },
    { label: '开机自启', type: 'checkbox', checked: !!cfg.desktop.autoLaunch, click: (mi) => applyAutoLaunch(mi.checked) },
    { label: '关闭窗口时最小化到托盘', type: 'checkbox', checked: !!cfg.desktop.closeToTray, click: (mi) => { cfg.desktop.closeToTray = !!mi.checked; saveCfg(); broadcastCfg(); refreshTray(); } },
    { type: 'separator' },
    { label: '重新加载界面（F5）', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload(); } },
    { label: '退出', click: () => quitApp() }
  ]));
}
function createTray() {
  tray = new Tray(trayImg);
  /* macOS 点击托盘默认弹菜单（setContextMenu 后 click 事件不触发）；Windows / Linux 单击直接打开主窗口 */
  if (process.platform !== 'darwin') tray.on('click', () => showMain());
  tray.on('double-click', () => showMain());
  refreshTray();
}
async function pickWorkspaceFolder(opts) {
  try {
    const r = await dialog.showOpenDialog(mainWindow || undefined, {
      title: (opts && opts.copy) ? '选择新的 AI 工作区文件夹（会把旧文件复制过去）' : '选择 AI 的工作区文件夹（AI 只能读写这个文件夹里的文件）',
      defaultPath: bridge ? bridge.root : defaultRoot(),
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    return setWorkspaceRoot(r.filePaths[0], opts || {});
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
/* 0.32：把旧工作区的文件复制到新工作区（不删旧文件，作备份；跳过依赖 / 版本库等大目录） */
function copyWorkspaceFiles(oldRoot, newRoot) {
  const oldAbs = path.resolve(oldRoot || '');
  const newAbs = path.resolve(newRoot || '');
  if (!oldAbs || !newAbs || oldAbs === newAbs) return { copied: 0, bytes: 0, skipped: 0 };
  const rel = path.relative(oldAbs, newAbs);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return { copied: 0, bytes: 0, skipped: 0, note: '新目录位于旧目录内部，未复制' };
  const skipDirs = new Set(['node_modules', '.git', '.hg', '.svn', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.cache', 'dist', 'build', 'out']);
  let copied = 0, bytes = 0, skipped = 0;
  fs.mkdirSync(newAbs, { recursive: true });
  (function walk(s, d) {
    let ents = [];
    try { ents = fs.readdirSync(s, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      const sp = path.join(s, ent.name), dp = path.join(d, ent.name);
      try {
        if (ent.isDirectory()) {
          if (skipDirs.has(ent.name)) { skipped++; continue; }
          fs.mkdirSync(dp, { recursive: true });
          walk(sp, dp);
        } else if (ent.isFile()) {
          const st = fs.statSync(sp);
          fs.copyFileSync(sp, dp);
          copied++; bytes += st.size;
        }
      } catch (e) { skipped++; }
    }
  })(oldAbs, newAbs);
  return { copied: copied, bytes: bytes, skipped: skipped };
}
function setWorkspaceRoot(dir, opts) {
  try {
    opts = opts || {};
    const oldRoot = bridge ? bridge.root : '';
    let copiedInfo = null;
    if (opts.copy && oldRoot) {
      const targetAbs = path.resolve(String(dir || ''));
      if (!fs.existsSync(targetAbs)) fs.mkdirSync(targetAbs, { recursive: true });
      copiedInfo = copyWorkspaceFiles(oldRoot, targetAbs);
    }
    bridge.setRoot(dir);
    cfg.workspaceRoot = bridge.root;
    saveCfg();
    refreshTray();
    broadcastCfg();
    return { ok: true, root: bridge.root, copied: copiedInfo ? copiedInfo.copied : undefined, copiedBytes: copiedInfo ? copiedInfo.bytes : undefined, skipped: copiedInfo ? copiedInfo.skipped : undefined, note: copiedInfo && copiedInfo.note ? copiedInfo.note : '' };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
/* 0.32：切换应用数据目录（复制现有数据 → 写指针 → 重启）；dir 为空 / 默认目录 = 恢复默认 */
function changeDataDir(dir, opts) {
  try {
    opts = opts || {};
    const current = app.getPath('userData');
    const defAbs = path.resolve(DEFAULT_USER_DATA);
    const target = dir && String(dir).trim() ? path.resolve(String(dir).trim()) : defAbs;
    if (target === path.resolve(current)) return { ok: true, dir: current, already: true, restarting: false };
    let copiedInfo = null;
    if (target !== defAbs) {
      fs.mkdirSync(target, { recursive: true });
      if (opts.move !== false) copiedInfo = dataDirUtil.copyDir(current, target);
      dataDirUtil.writePointer(DEFAULT_USER_DATA, target);
    } else {
      /* 恢复默认位置：把当前自定义目录里的较新数据复制回默认目录，再删指针（旧的自定义目录保留作备份） */
      if (opts.move !== false && path.resolve(current) !== defAbs) {
        try { copiedInfo = dataDirUtil.copyDir(current, defAbs); } catch (e) { return { ok: false, error: '复制回默认目录失败：' + String((e && e.message) || e) }; }
      }
      dataDirUtil.writePointer(DEFAULT_USER_DATA, '');
    }
    setTimeout(function () {
      try { app.relaunch(); } catch (e) {}
      try { app.exit(0); } catch (e) { try { app.quit(); } catch (e2) {} }
    }, 650);
    return { ok: true, dir: target, from: current, restoredDefault: target === defAbs, copied: copiedInfo ? copiedInfo.copied : 0, bytes: copiedInfo ? copiedInfo.bytes : 0, skipped: copiedInfo ? copiedInfo.skipped : 0, restarting: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
function applyAutoLaunch(on) {
  on = !!on;
  try {
    if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
    else app.setLoginItemSettings({ openAtLogin: on });
    cfg.desktop.autoLaunch = on;
    saveCfg();
    broadcastCfg();
    refreshTray();
    return { ok: true, autoLaunch: on };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}
function setShortcut(acc) {
  acc = String(acc || '').trim();
  if (!acc) return { ok: false, error: '快捷键不能为空' };
  const old = cfg.desktop.shortcut;
  try {
    globalShortcut.unregisterAll();
    const ok = globalShortcut.register(acc, () => toggleMain());
    if (!ok) {
      if (old) { try { globalShortcut.register(old, () => toggleMain()); } catch (e) {} }
      registerPetLockShortcut();
      return { ok: false, error: '这个快捷键被其他程序占用了，换一个试试' };
    }
    cfg.desktop.shortcut = acc;
    registerPetLockShortcut();
    saveCfg();
    broadcastCfg();
    return { ok: true, shortcut: acc };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}
function registerUiShortcut() {
  const want = cfg.desktop.shortcut || 'CommandOrControl+Alt+W';
  const list = [want, 'CommandOrControl+Alt+W', 'CommandOrControl+Shift+W', 'CommandOrControl+Alt+K', 'Alt+Shift+W', 'F9'];
  for (let i = 0; i < list.length; i++) {
    const acc = list[i];
    try {
      if (globalShortcut.register(acc, () => toggleMain())) {
        if (acc !== want) { cfg.desktop.shortcut = acc; saveCfg(); broadcastCfg(); }
        return acc;
      }
    } catch (e) {}
  }
  return '';
}
function buildAppMenu() {
  const template = [
    {
      label: '文件', submenu: [
        { label: '显示 / 隐藏主窗口', accelerator: cfg.desktop.shortcut || undefined, registerAccelerator: false, click: () => toggleMain() },
        { label: '显示 / 隐藏桌宠', click: () => updatePetConfig({ enabled: !cfg.pet.enabled }) },
        { label: '更换工作区文件夹…', click: () => pickWorkspaceFolder() },
        { type: 'separator' },
        { label: '退出', accelerator: process.platform === 'darwin' ? 'Command+Q' : 'Alt+F4', click: () => quitApp() }
      ]
    },
    { label: '编辑', submenu: [{ role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' }, { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' }] },
    {
      label: '视图', submenu: [
        { role: 'reload', label: '刷新' },
        { role: 'forceReload', label: '强制刷新（忽略缓存）' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' }, { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '缩小' },
        { type: 'separator' }, { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '帮助', submenu: [
        { label: '打开项目文件夹', click: () => shell.openPath(APP_ROOT) },
        { label: '打开数据文件夹', click: () => shell.openPath(app.getPath('userData')) },
        { label: '启动本地桥接（Python 版）说明', click: () => shell.openPath(path.join(APP_ROOT, 'README.md')) },
        { type: 'separator' },
        { label: '关于 ' + APP_NAME, click: () => { showMain(); try { mainWindow.webContents.executeJavaScript("window.Settings && window.Settings.open('about')").catch(() => {}); } catch (e) {} } }
      ]
    }
  ];
  try { Menu.setApplicationMenu(Menu.buildFromTemplate(template)); } catch (e) {}
}

/* ---------------- 退出 ---------------- */
function quitApp() {
  isQuitting = true;
  try { saveCfg(); } catch (e) {}
  try { globalShortcut.unregisterAll(); } catch (e) {}
  try { if (bridge) bridge.close(); } catch (e) {}
  try { if (petWin && !petWin.isDestroyed()) petWin.destroy(); } catch (e) {}
  try { if (tray) { tray.destroy(); tray = null; } } catch (e) {}
  try { app.quit(); } catch (e) {}
  setTimeout(() => { try { app.exit(0); } catch (e) {} }, 900);
}

/* ---------------- IPC ---------------- */
function setupIpc() {
  const petFrom = (e) => !!(petWin && !petWin.isDestroyed() && e.sender === petWin.webContents);

  ipcMain.on('wb:init', (e) => {
    e.returnValue = Object.assign({ isDesktop: true }, publicState());
  });

  /* 桌宠（主窗口调用） */
  ipcMain.on('pet:get', (e) => { e.returnValue = publicPet(); });
  ipcMain.on('pet:pos', (e) => {
    try {
      if (petWin && !petWin.isDestroyed()) { const [x, y] = petWin.getPosition(); e.returnValue = { x: x, y: y }; }
      else e.returnValue = { x: 0, y: 0 };
    } catch (err) { e.returnValue = { x: 0, y: 0 }; }
  });
  ipcMain.handle('pet:set', (e, patch) => updatePetConfig(patch || {}));
  ipcMain.on('pet:event', (e, payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (petWin && !petWin.isDestroyed()) { try { petWin.webContents.send('pet:event', payload); } catch (err) {} }
    if (payload.type === 'notify') {
      showNotify(payload.title || APP_NAME, payload.body || '');
    }
  });
  ipcMain.on('notify:show', (e, d) => { if (d) showNotify(d.title || APP_NAME, d.body || ''); });

  /* 主窗口自身的桌宠窗口 IPC（pet-preload） */
  ipcMain.on('pet:interactive', (e, on) => {
    if (!petFrom(e) || !petWin || petWin.isDestroyed()) return;
    if (cfg.pet.locked) return;
    setPetMouse(!on, !on);
  });
  ipcMain.on('pet:move', (e, pos) => {
    if (!petFrom(e) || !petWin || petWin.isDestroyed()) return;
    if (cfg.pet.locked || !pos) return;
    /* 0.16：每次移动都显式带上固定宽高。旧版只调 setPosition()，在 Windows 分数缩放（实测 175%）下
       每帧会把窗口撑大约 1.4 DIP，拖动/长按越久越大；改用固定尺寸 setBounds 后不再漂移。 */
    const w = Math.round(PET_W * cfg.pet.scale), h = Math.round(PET_H * cfg.pet.scale);
    const b = petWin.getBounds();
    const c = clampPetPos(Number(pos.x) || b.x, Number(pos.y) || b.y, w, h);
    try { petWin.setBounds({ x: c.x, y: c.y, width: w, height: h }); } catch (err) {}
  });
  ipcMain.on('pet:savepos', (e) => {
    if (!petFrom(e) || !petWin || petWin.isDestroyed()) return;
    try { const [x, y] = petWin.getPosition(); cfg.pet.x = x; cfg.pet.y = y; scheduleSave(); } catch (err) {}
  });
  ipcMain.on('pet:menu', (e) => {
    if (!petFrom(e) || !petWin || petWin.isDestroyed()) return;
    try { Menu.buildFromTemplate(petMenuTemplate()).popup({ window: petWin }); } catch (err) {}
  });
  ipcMain.on('pet:open-main', (e) => { if (petFrom(e)) showMain(); });
  ipcMain.on('pet:say-now', (e) => { if (petFrom(e) && petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:say-now'); });
  ipcMain.on('pet:ai-say', () => { requestPetAi(); });

  /* 0.29：伙伴区（局域网房间服务：HTTP + SSE + UDP 发现） */
  /* 0.30：新主进程标记 —— preload 用它识别「页面被刷新了但主进程还是旧版」，好给出明确提示而不是原始 IPC 报错 */
  ipcMain.on('party:ping', (e) => { e.returnValue = true; });
  ipcMain.handle('party:hostStart', async (e, opts) => {
    try {
      if (partyRoom) { try { partyRoom.close(); } catch (e0) {} partyRoom = null; }
      const o = opts || {};
      const pwd = String(o.password == null ? '' : o.password);
      if (pwd.length < 4) return { ok: false, error: '房间密码至少 4 位' };
      const filesDir = path.join(app.getPath('userData'), 'party-files', 'room-' + Date.now().toString(36));
      fs.mkdirSync(filesDir, { recursive: true });
      const stateFile = path.join(app.getPath('userData'), 'party-state.json');   /* 0.33：游戏桌 / 对局存档（关房、重启后还能接着下） */
      const room = new PartyRoom({ name: o.name, hostNick: o.hostNick, password: pwd, filesDir: filesDir, stateFile: stateFile });
      const prefPort = Number(o.port);
      const pref = (prefPort >= 1024 && prefPort <= 65535) ? [prefPort] : [45900, 45901, 45902, 45903, 45904, 45905, 0];
      await room.listen(pref);
      partyRoom = room;
      return { ok: true, token: room.hostToken, me: { id: room.hostId, nick: room.hostNick }, room: { id: room.id, name: room.name, host: room.hostNick }, info: room.info(), phone: room.phoneInfo() };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('party:hostStop', () => { try { if (partyRoom) partyRoom.close(); } catch (e) {} partyRoom = null; return { ok: true }; });
  ipcMain.handle('party:status', () => ({ ok: true, hosting: !!partyRoom, info: partyRoom ? partyRoom.info() : null, phone: partyRoom ? partyRoom.phoneInfo() : null }));
  ipcMain.handle('party:discover', async (e, opts) => {
    try { return { ok: true, list: await discover({ timeout: (opts && Number(opts.timeout)) || 1800 }), addrs: lanAddrs() }; }
    catch (err) { return { ok: false, error: String(err), list: [], addrs: [] }; }
  });
  ipcMain.handle('party:lanAddrs', () => lanAddrs());

  /* 工作区 / 文件夹 */
  ipcMain.on('workspace:info', (e) => {
    e.returnValue = { root: bridge ? bridge.root : '', port: bridge ? bridge.port : 0, url: bridge ? ('http://127.0.0.1:' + bridge.port) : '', shell: bridge ? bridge.shell : '' };
  });
  ipcMain.handle('workspace:setRoot', (e, dir, opts) => setWorkspaceRoot(dir, opts || {}));
  ipcMain.handle('workspace:pickFolder', (e, opts) => pickWorkspaceFolder(opts || {}));
  ipcMain.handle('workspace:openFolder', () => {
    if (bridge) shell.openPath(bridge.root);
    return { ok: true, root: bridge ? bridge.root : '' };
  });

  /* 桌面设置 */
  ipcMain.handle('desktop:set', (e, patch) => {
    patch = patch || {};
    if (patch.closeToTray !== undefined) cfg.desktop.closeToTray = !!patch.closeToTray;
    saveCfg();
    refreshTray();
    broadcastCfg();
    return publicState();
  });
  ipcMain.handle('desktop:setShortcut', (e, acc) => setShortcut(acc));
  ipcMain.handle('app:setAutoLaunch', (e, on) => applyAutoLaunch(on));
  ipcMain.on('app:info', (e) => { e.returnValue = publicState(); });
  ipcMain.handle('app:openData', () => { shell.openPath(app.getPath('userData')); return true; });
  /* 0.32：AI / 设置面板可读写 desktop-config.json；数据目录信息与迁移；重启 */
  ipcMain.handle('app:getConfig', () => desktopConfigPublic());
  ipcMain.handle('app:setConfig', async (e, patch) => {
    patch = (patch && typeof patch === 'object') ? patch : {};
    try {
      if (typeof patch.workspaceRoot === 'string' && patch.workspaceRoot.trim()) {
        const r = setWorkspaceRoot(patch.workspaceRoot.trim(), { copy: !!patch.copyWorkspace });
        if (!r.ok) return { ok: false, error: r.error };
      }
      if (patch.pet && typeof patch.pet === 'object') updatePetConfig(patch.pet);
      if (patch.desktop && typeof patch.desktop === 'object') {
        if (patch.desktop.closeToTray !== undefined) cfg.desktop.closeToTray = !!patch.desktop.closeToTray;
        if (patch.desktop.autoLaunch !== undefined) applyAutoLaunch(!!patch.desktop.autoLaunch);
        if (typeof patch.desktop.shortcut === 'string' && patch.desktop.shortcut.trim()) { const sr = setShortcut(patch.desktop.shortcut.trim()); if (sr && sr.ok === false) return { ok: false, error: sr.error }; }
        saveCfg(); refreshTray(); broadcastCfg();
      }
      if (patch.win && typeof patch.win === 'object') {
        ['w', 'h', 'x', 'y'].forEach((k) => { if (typeof patch.win[k] === 'number' && isFinite(patch.win[k])) cfg.win[k] = patch.win[k]; });
        if (typeof patch.win.maximized === 'boolean') cfg.win.maximized = patch.win.maximized;
        saveCfg();
      }
      return { ok: true, config: desktopConfigPublic() };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('app:dataInfo', () => {
    const current = app.getPath('userData');
    let stats = { files: 0, bytes: 0 };
    try { stats = dataDirUtil.dirStats(current); } catch (e) {}
    return { ok: true, userData: current, defaultUserData: DEFAULT_USER_DATA, dataCustom: DATA_DIR_CUSTOM, dir: dataDirUtil.readPointer(DEFAULT_USER_DATA), stats: stats, workspaceRoot: bridge ? bridge.root : '' };
  });
  ipcMain.handle('app:pickDataDir', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow || undefined, { title: '选择新的应用数据目录（对话 / 设置 / 存档）', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
      return { ok: true, dir: r.filePaths[0] };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
  ipcMain.handle('app:setDataDir', (e, dir, opts) => changeDataDir(dir, opts || {}));
  ipcMain.handle('app:relaunch', () => {
    setTimeout(function () { try { app.relaunch(); } catch (e) {} try { app.exit(0); } catch (e) { try { app.quit(); } catch (e2) {} } }, 450);
    return { ok: true, restarting: true };
  });
  ipcMain.handle('app:openExternal', (e, url) => { if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(String(url)); return true; });
  /* 0.25：预览「在新标签页打开」——写临时 html 到 userData/preview-open/，交给系统默认浏览器；保留最近 20 个，旧的自动清掉 */
  ipcMain.handle('preview:open-tab', async (e, payload) => {
    try {
      const pl = payload || {};
      let name = String(pl.name || 'preview.html').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80) || 'preview.html';
      if (!/\.html?$/i.test(name)) name += '.html';
      let html = String(pl.html == null ? '' : pl.html);
      if (html.length > 8 * 1024 * 1024) return { ok: false, error: '内容超过 8MB，无法在浏览器里打开' };
      const dir = path.join(app.getPath('userData'), 'preview-open');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, Date.now().toString(36) + '-' + name);
      fs.writeFileSync(file, html, 'utf8');
      try {
        const olds = fs.readdirSync(dir).map((f) => path.join(dir, f)).sort();
        while (olds.length > 20) { try { fs.unlinkSync(olds.shift()); } catch (e0) {} }
      } catch (e1) {}
      if (!process.env.WB_NO_OPEN_PREVIEW) {
        const err = await shell.openPath(file);
        if (err) return { ok: false, error: err, path: file };
      }
      return { ok: true, path: file, bytes: html.length };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.on('open-external', (e, url) => { if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(String(url)); });
  ipcMain.on('shell:show-item', (e, p) => { try { shell.showItemInFolder(String(p || '')); } catch (err) {} });
  ipcMain.handle('dialog:pickFile', async (e, opts) => {
    try {
      const r = await dialog.showOpenDialog(mainWindow || undefined, Object.assign({ properties: ['openFile'] }, opts || {}));
      return r.canceled ? '' : (r.filePaths[0] || '');
    } catch (err) { return ''; }
  });

  /* 窗口按钮 */
  ipcMain.on('win:min', () => { if (mainWindow) mainWindow.minimize(); });
  ipcMain.on('win:max', () => { if (!mainWindow) return; if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize(); });
  ipcMain.on('win:close', () => { if (mainWindow) mainWindow.close(); });
  ipcMain.on('app:quit', () => quitApp());
}

/* ---------------- 启动 ---------------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { showMain(); });

  /* 0.32：桌面端右键菜单（复制 / 粘贴 / 剪切 / 全选 / 撤销 / 重做 / 搜索）—— 主窗口、桌宠、预览 iframe 都生效 */
  app.on('web-contents-created', (ev, contents) => {
    try {
      contents.on('context-menu', (e, params) => {
        try {
          const tmpl = buildContextMenuTemplate(params, { shell: shell });
          if (!tmpl || !tmpl.length) return;
          const win = BrowserWindow.fromWebContents(contents) || (mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined);
          Menu.buildFromTemplate(tmpl).popup(win ? { window: win } : {});
        } catch (err) { console.error('[desktop] context menu failed:', err); }
      });
    } catch (err) {}
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.pixelclassroom.workbench');
    loadCfg();
    /* 0.29：应用图标用 assets/icon-*.png（用户设计的图标）；文件缺失时回退到程序画的像素图标 */
    try { const ip = path.join(APP_ROOT, 'assets', 'icon-256.png'); if (fs.existsSync(ip)) iconImg = nativeImage.createFromPath(ip); } catch (e) {}
    if (!iconImg || iconImg.isEmpty()) iconImg = nativeImage.createFromBuffer(makeIconPng(256));
    try { const tp = path.join(APP_ROOT, 'assets', 'icon-32.png'); if (fs.existsSync(tp)) trayImg = nativeImage.createFromPath(tp); } catch (e) {}
    if (!trayImg || trayImg.isEmpty()) trayImg = nativeImage.createFromBuffer(makeIconPng(32));
    try { if (process.platform === 'darwin' && app.dock) app.dock.setIcon(iconImg); } catch (e) {}
    setupIpc();
    try {
      bridge = createBridge({
        root: cfg.workspaceRoot || defaultRoot(),
        auditFile: path.join(app.getPath('userData'), 'bridge-audit.log'),
        extraRoots: [app.getPath('userData')],
        runtimeDir: path.join(app.getPath('userData'), 'runtimes')
      });
      cfg.workspaceRoot = bridge.root;
      await bridge.listen([8766, 8767, 8768, 8769, 8770, 8771, 8772]);
      console.log('[desktop] bridge on http://127.0.0.1:' + bridge.port + ' · root=' + bridge.root);
    } catch (e) {
      console.error('[desktop] bridge failed:', e);
    }
    /* 0.24：把旧版散落在随机端口来源里的数据合并进 file:// 存储（一次性；没有旧来源时立刻返回） */
    try {
      const mr = await migrateLegacyData({ userData: app.getPath('userData'), log: (m) => console.log(m) });
      if (mr && mr.merged) console.log('[desktop] 旧数据迁移：合并 ' + mr.merged + ' 个键（' + (mr.origins || 0) + ' 个旧来源）' + (mr.failed && mr.failed.length ? ' · ' + mr.failed.length + ' 个暂时跳过' : ''));
    } catch (e) { console.error('[desktop] legacy migration failed:', e); }
    createMainWindow();
    booting = false;
    try { createTray(); } catch (e) { console.error('[desktop] tray failed:', e); }
    try { const acc = registerUiShortcut(); console.log('[desktop] shortcut: ' + (acc || '（都被占用，未注册）')); } catch (e) {}
    try { const lk = registerPetLockShortcut(); console.log('[desktop] pet lock shortcut: ' + (lk ? PET_LOCK_ACC : '（被占用，未注册）')); } catch (e) {}
    buildAppMenu();
    if (cfg.pet.enabled) createPetWindow();
    try { applyAutoLaunch(cfg.desktop.autoLaunch); } catch (e) {}
    screen.on('display-metrics-changed', () => { if (petWin && !petWin.isDestroyed()) {
      try {
        const b = petWin.getBounds();
        const c = clampPetPos(b.x, b.y, b.width, b.height);
        petWin.setPosition(c.x, c.y);
        petWin.webContents.send('pet:config', publicPet());
      } catch (e) {}
    } });
  });

  app.on('window-all-closed', () => {
    if (booting) return;   /* 0.24：启动迁移的隐藏窗口关闭不等于用户关了窗口 */
    // 托盘常驻：关掉窗口不退出（除非用户在设置里关了「关闭到托盘」并且真的关了）
    if (isQuitting) { app.quit(); return; }
    if (!cfg.desktop.closeToTray) app.quit();
  });
  app.on('before-quit', () => {
    isQuitting = true;
    clearTimeout(saveTimer);
    saveCfg();
    try { globalShortcut.unregisterAll(); } catch (e) {}
    try { if (bridge) bridge.close(); } catch (e) {}
    try { if (partyRoom) partyRoom.close(); } catch (e) {}
  });
  app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} });
}

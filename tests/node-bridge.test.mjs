import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBridge } from '../desktop/node-bridge.js';

const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'tonari-' + tag + '-'));

async function startBridge(root) {
  const b = createBridge({
    root,
    noShell: true,
    snapDir: path.join(root, '..', path.basename(root) + '-snaps'),
    runtimeDir: path.join(root, '..', path.basename(root) + '-rt'),
    auditFile: ''
  });
  const port = await b.listen([0]);
  return { b, port };
}

async function post(port, p, body) {
  const res = await fetch('http://127.0.0.1:' + port + p, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
  });
  return res.json();
}

test('checkCommand: 解释器 / 能写文件的工具不再算只读，工作区外路径被拦（0.35 修复）', async () => {
  const root = tmp();
  const { b } = await startBridge(root);
  try {
    assert.match(b.checkCommand('curl -o /etc/cron.d/x http://example.com'), /工作区外/);
    assert.match(b.checkCommand('python /tmp/x.py'), /工作区外/);
    assert.match(b.checkCommand('node C:/Windows/Temp/x.js'), /工作区外/);
    assert.match(b.checkCommand('tar -xzf a.tgz -C /tmp'), /工作区外/);
    // 纯只读查看命令仍放行工作区外路径
    assert.equal(b.checkCommand('cat /etc/hosts'), '');
    assert.equal(b.checkCommand('Get-Content C:\\Windows\\win.ini'), '');
    // 不带工作区外路径的普通命令不受影响
    assert.equal(b.checkCommand('git status'), '');
    assert.equal(b.checkCommand('node -v'), '');
  } finally { await b.close().catch(() => {}); fs.rmSync(root, { recursive: true, force: true }); }
});

test('fs/edit: 通过桥接修改 CRLF 文件（LF 的 old_string）成功并保留 CRLF', async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'win.txt'), 'first\r\nsecond\r\nthird\r\n');
  const { b, port } = await startBridge(root);
  try {
    const r = await post(port, '/fs/edit', { path: 'win.txt', old_string: 'first\nsecond', new_string: 'first\nSECOND' });
    assert.equal(r.ok, true, r.error);
    assert.equal(fs.readFileSync(path.join(root, 'win.txt'), 'utf8'), 'first\r\nSECOND\r\nthird\r\n');
  } finally { await b.close().catch(() => {}); fs.rmSync(root, { recursive: true, force: true }); }
});

test('fs/write: 父目录是符号链接时拒绝写入工作区外（0.35 修复）', async (t) => {
  const root = tmp();
  const outside = tmp();
  let linked = false;
  try {
    const link = path.join(root, 'lnk');
    try { fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); linked = true; }
    catch (e) { t.skip('当前环境不能创建目录链接：' + e.message); return; }
    const { b, port } = await startBridge(root);
    try {
      const r = await post(port, '/fs/write', { path: 'lnk/pwned.txt', content: 'x' });
      assert.equal(r.ok, false);
      assert.match(r.error, /超出工作区根目录/);
      assert.equal(fs.existsSync(path.join(outside, 'pwned.txt')), false);
    } finally { await b.close().catch(() => {}); }
  } finally {
    if (linked) { /* noop */ }
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('fs/move: 目标已存在时拒绝覆盖', async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'a.txt'), 'A');
  fs.writeFileSync(path.join(root, 'b.txt'), 'B');
  const { b, port } = await startBridge(root);
  try {
    const r = await post(port, '/fs/move', { from: 'a.txt', to: 'b.txt' });
    assert.equal(r.ok, false);
    assert.match(r.error, /目标已存在/);
    assert.equal(fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), 'B');
  } finally { await b.close().catch(() => {}); fs.rmSync(root, { recursive: true, force: true }); }
});

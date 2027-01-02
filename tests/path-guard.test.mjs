import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import guard from '../desktop/path-guard.js';

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tonari-' + tag + '-'));
}

test('safeResolve: 工作区内的普通相对路径通过', () => {
  const root = tmpdir('guard');
  try {
    const full = guard.safeResolve(root, 'src/main.py');
    assert.equal(full, path.join(root, 'src', 'main.py'));
    assert.ok(guard.isInside(root, full));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('safeResolve: 拒绝绝对路径与 .. 越界', () => {
  const root = tmpdir('guard2');
  try {
    assert.throws(() => guard.safeResolve(root, '/etc/passwd'), /不要传绝对路径/);
    assert.throws(() => guard.safeResolve(root, 'C:/Windows/win.ini'), /不要传绝对路径/);
    assert.throws(() => guard.safeResolve(root, '../outside.txt'), /超出工作区根目录/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('safeResolve: 父目录是指向外部的符号链接时，新文件不能写穿（0.35 修复）', (t) => {
  const root = tmpdir('guard3');
  const outside = tmpdir('guard3-out');
  try {
    const link = path.join(root, 'lnk');
    try { fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); }
    catch (e) { t.skip('当前环境不能创建目录链接：' + e.message); return; }
    assert.throws(() => guard.safeResolve(root, 'lnk/pwned.txt'), /超出工作区根目录/);
    assert.throws(() => guard.safeResolve(root, 'lnk/sub/pwned.txt'), /超出工作区根目录/);
    assert.equal(fs.existsSync(path.join(outside, 'pwned.txt')), false);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {}
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('safeResolve: 指向工作区内部已有文件的符号链接仍可用', (t) => {
  const root = tmpdir('guard4');
  try {
    const a = path.join(root, 'a.txt');
    fs.writeFileSync(a, 'hello');
    const link = path.join(root, 'b.txt');
    try { fs.symlinkSync(a, link, 'file'); }
    catch (e) { t.skip('当前环境不能创建文件符号链接：' + e.message); return; }
    assert.equal(guard.safeResolve(root, 'b.txt'), path.join(root, 'b.txt'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

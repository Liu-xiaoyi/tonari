import test from 'node:test';
import assert from 'node:assert/strict';
import te from '../desktop/text-edit.js';

test('applyEdit: LF 文件正常替换', () => {
  const r = te.applyEdit('line1\nline2\nline3\n', 'line2', 'LINE2', false);
  assert.equal(r.ok, true);
  assert.equal(r.count, 1);
  assert.equal(r.text, 'line1\nLINE2\nline3\n');
});

test('applyEdit: CRLF 文件用 LF 的 old_string 也能改，写回仍是 CRLF（0.35 修复）', () => {
  const src = 'first\r\nsecond\r\nthird\r\n';
  const r = te.applyEdit(src, 'first\nsecond', 'first\nSECOND', false);
  assert.equal(r.ok, true);
  assert.equal(r.count, 1);
  assert.equal(r.text, 'first\r\nSECOND\r\nthird\r\n');
  assert.equal(/\r\n/.test(r.text), true);
  assert.equal(/[^\r]\n/.test(r.text), false);
});

test('applyEdit: CRLF 文件插入多行时新内容也用 CRLF', () => {
  const r = te.applyEdit('a\r\nb\r\n', 'a', 'a\nx\ny', false);
  assert.equal(r.ok, true);
  assert.equal(r.text, 'a\r\nx\r\ny\r\nb\r\n');
});

test('applyEdit: LF 文件用 CRLF 的 old_string 也能匹配', () => {
  const r = te.applyEdit('a\nb\nc\n', 'a\r\nb', 'a\nB', false);
  assert.equal(r.ok, true);
  assert.equal(r.text, 'a\nB\nc\n');
});

test('applyEdit: replace_all 统计全部并替换', () => {
  const r = te.applyEdit('x\r\nx\r\n', 'x', 'y', true);
  assert.equal(r.ok, true);
  assert.equal(r.count, 2);
  assert.equal(r.text, 'y\r\ny\r\n');
});

test('applyEdit: 多处匹配且未 replace_all 时报错', () => {
  const r = te.applyEdit('a\na\n', 'a', 'b', false);
  assert.equal(r.ok, false);
  assert.match(r.error, /匹配到 2 处/);
});

test('applyEdit: 不匹配与空 old_string 报错', () => {
  assert.equal(te.applyEdit('abc', 'zzz', 'y', false).ok, false);
  assert.equal(te.applyEdit('abc', '', 'y', false).ok, false);
});

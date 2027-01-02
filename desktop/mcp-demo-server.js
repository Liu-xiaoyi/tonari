#!/usr/bin/env node
/* =========================================================
   Tonari · MCP 示例服务器（stdio · 零依赖）
   用途：给「设置 → MCP」当测试对象，验证宿主 ↔ MCP 的握手、列工具、调工具。
   普通启动：node desktop/mcp-demo-server.js
   协议：JSON-RPC 2.0，每行一条 JSON；支持 initialize / tools/list / tools/call / ping。
   工具：echo（回显） / add（求和） / reverse_text（倒序） / now（本机时间）
   ========================================================= */
'use strict';
const readline = require('readline');
const os = require('os');

const TOOLS = [
  {
    name: 'echo',
    description: '原样返回输入的文字（测试连通性用）',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要回显的文字' } }, required: ['text'] }
  },
  {
    name: 'add',
    description: '计算一组数字的和',
    inputSchema: {
      type: 'object',
      properties: { numbers: { type: 'array', items: { type: 'number' }, description: '数字列表，例如 [1, 2, 3]' } },
      required: ['numbers']
    }
  },
  {
    name: 'reverse_text',
    description: '把文字倒过来输出',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要倒序的文字' } }, required: ['text'] }
  },
  {
    name: 'now',
    description: '返回这台电脑当前的日期与时间',
    inputSchema: { type: 'object', properties: {} }
  }
];

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: id, result: result }) + '\n'); }
function fail(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: id, error: { code: code, message: message } }) + '\n'); }

function callTool(name, a) {
  a = a || {};
  if (name === 'echo') return { content: [{ type: 'text', text: String(a.text == null ? '' : a.text) }] };
  if (name === 'reverse_text') return { content: [{ type: 'text', text: Array.from(String(a.text == null ? '' : a.text)).reverse().join('') }] };
  if (name === 'add') {
    const arr = Array.isArray(a.numbers) ? a.numbers : [];
    const bad = arr.filter((x) => typeof x !== 'number' || !isFinite(x));
    if (bad.length) return { isError: true, content: [{ type: 'text', text: 'numbers 里有不是数字的项：' + JSON.stringify(bad) }] };
    const sum = arr.reduce((s, x) => s + x, 0);
    return { content: [{ type: 'text', text: arr.join(' + ') + ' = ' + sum }] };
  }
  if (name === 'now') {
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return { content: [{ type: 'text', text: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '（' + (Intl.DateTimeFormat().resolvedOptions().timeZone || '本机时区') + '）' }] };
  }
  return null;
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  line = String(line || '').trim();
  if (!line) return;
  let msg;
  try { msg = JSON.parse(line); } catch (e) { return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.id == null) return; /* 通知（notifications/initialized 等）不用回 */
  const m = msg.method;
  if (m === 'initialize') {
    return reply(msg.id, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'wb-demo-mcp', version: '1.0.0' }
    });
  }
  if (m === 'ping') return reply(msg.id, {});
  if (m === 'tools/list') return reply(msg.id, { tools: TOOLS });
  if (m === 'tools/call') {
    const p = (msg.params && typeof msg.params === 'object') ? msg.params : {};
    const r = callTool(String(p.name || ''), p.arguments || {});
    if (r) return reply(msg.id, r);
    return fail(msg.id, -32602, '未知工具：' + String(p.name || ''));
  }
  fail(msg.id, -32601, 'Method not found: ' + String(m || ''));
});
process.stderr.write('[wb-demo-mcp] node ' + process.version + ' on ' + os.platform() + ', 等待 JSON-RPC…\n');

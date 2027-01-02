#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tonari · MCP 示例服务器（stdio · 只依赖标准库）
用途：给「设置 → MCP」当测试对象，验证宿主 ↔ MCP 的握手、列工具、调工具。
普通启动：python bridge/mcp_demo_server.py
协议：JSON-RPC 2.0，每行一条 JSON；支持 initialize / tools/list / tools/call / ping。
工具：echo（回显） / add（求和） / reverse_text（倒序） / now（本机时间）
"""
import json
import os
import platform
import sys
import time

TOOLS = [
    {
        'name': 'echo',
        'description': '原样返回输入的文字（测试连通性用）',
        'inputSchema': {'type': 'object', 'properties': {'text': {'type': 'string', 'description': '要回显的文字'}}, 'required': ['text']},
    },
    {
        'name': 'add',
        'description': '计算一组数字的和',
        'inputSchema': {
            'type': 'object',
            'properties': {'numbers': {'type': 'array', 'items': {'type': 'number'}, 'description': '数字列表，例如 [1, 2, 3]'}},
            'required': ['numbers'],
        },
    },
    {
        'name': 'reverse_text',
        'description': '把文字倒过来输出',
        'inputSchema': {'type': 'object', 'properties': {'text': {'type': 'string', 'description': '要倒序的文字'}}, 'required': ['text']},
    },
    {
        'name': 'now',
        'description': '返回这台电脑当前的日期与时间',
        'inputSchema': {'type': 'object', 'properties': {}},
    },
]


def reply(rid, result):
    sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': rid, 'result': result}, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def fail(rid, code, message):
    sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': rid, 'error': {'code': code, 'message': message}}, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def call_tool(name, a):
    a = a if isinstance(a, dict) else {}
    if name == 'echo':
        return {'content': [{'type': 'text', 'text': str(a.get('text') if a.get('text') is not None else '')}]}
    if name == 'reverse_text':
        return {'content': [{'type': 'text', 'text': str(a.get('text') if a.get('text') is not None else '')[::-1]}]}
    if name == 'add':
        arr = a.get('numbers') if isinstance(a.get('numbers'), list) else []
        bad = [x for x in arr if not isinstance(x, (int, float)) or isinstance(x, bool)]
        if bad:
            return {'isError': True, 'content': [{'type': 'text', 'text': 'numbers 里有不是数字的项：' + json.dumps(bad, ensure_ascii=False)}]}
        return {'content': [{'type': 'text', 'text': ' + '.join(str(x) for x in arr) + ' = ' + str(sum(arr))}]}
    if name == 'now':
        return {'content': [{'type': 'text', 'text': time.strftime('%Y-%m-%d %H:%M:%S') + '（Python ' + platform.python_version() + '）'}]}
    return None


def main():
    sys.stderr.write('[wb-demo-mcp] python ' + platform.python_version() + ' on ' + os.name + ', 等待 JSON-RPC…\n')
    sys.stderr.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        if not isinstance(msg, dict) or msg.get('id') is None:
            continue
        rid = msg.get('id')
        m = msg.get('method')
        if m == 'initialize':
            reply(rid, {'protocolVersion': '2025-06-18', 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'wb-demo-mcp', 'version': '1.0.0'}})
        elif m == 'ping':
            reply(rid, {})
        elif m == 'tools/list':
            reply(rid, {'tools': TOOLS})
        elif m == 'tools/call':
            p = msg.get('params') if isinstance(msg.get('params'), dict) else {}
            r = call_tool(str(p.get('name') or ''), p.get('arguments'))
            if r:
                reply(rid, r)
            else:
                fail(rid, -32602, '未知工具：' + str(p.get('name') or ''))
        else:
            fail(rid, -32601, 'Method not found: ' + str(m or ''))


if __name__ == '__main__':
    main()

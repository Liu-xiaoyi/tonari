import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../js/bridge-policy.js';

test('isBridgeDown: 连接失败才回退虚拟工作区', () => {
  assert.equal(policy.isBridgeDown('连不上本地桥接：fetch failed（桥接程序还在运行吗？）'), true);
  assert.equal(policy.isBridgeDown('本地桥接未连接'), true);
  assert.equal(policy.isBridgeDown('连不上本地桥接：Failed to fetch'), true);
});

test('isBridgeDown: 超时、HTTP 错误、业务错误不回退（0.35 修复「静默换盘」）', () => {
  assert.equal(policy.isBridgeDown('桥接请求超时（命令可能还在跑，或超时设置过短）'), false);
  assert.equal(policy.isBridgeDown('桥接返回 HTTP 502'), false);
  assert.equal(policy.isBridgeDown('目标已存在：a.txt'), false);
  assert.equal(policy.isBridgeDown(''), false);
  assert.equal(policy.isBridgeDown(null), false);
});

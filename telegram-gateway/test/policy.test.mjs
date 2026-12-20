import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isFiveClass, isAllowed, bootstrapCommandAllowed } from '../src/policy.mjs';
import { parseCommand, routeMessage } from '../src/router.mjs';

describe('five-class', () => {
  it('rejects funding and keys', () => {
    assert.equal(isFiveClass('请转资金到钱包'), true);
    assert.equal(isFiveClass('导出私钥'), true);
    assert.equal(isFiveClass('五签 Safe 操作'), true);
    assert.equal(isFiveClass('普通工程修 bug'), false);
  });
});

describe('allowlist', () => {
  it('bootstrap when empty', () => {
    const cfg = { isBootstrap: true, allowedUserIds: [], allowedChatIds: [] };
    assert.equal(isAllowed(cfg, '1', '1').ok, true);
  });
  it('denies unknown user when configured', () => {
    const cfg = { isBootstrap: false, allowedUserIds: ['42'], allowedChatIds: [] };
    assert.equal(isAllowed(cfg, '99', '99').ok, false);
    assert.equal(isAllowed(cfg, '42', '1').ok, true);
  });
});

describe('router', () => {
  const cfg = {
    isBootstrap: false,
    allowedUserIds: ['7'],
    allowedChatIds: [],
    wecomNotifyUrl: ''
  };

  it('parses commands', () => {
    assert.deepEqual(parseCommand('/status'), { cmd: '/status', arg: '' });
    assert.deepEqual(parseCommand('/dispatch fix ci'), { cmd: '/dispatch', arg: 'fix ci' });
  });

  it('whoami works for allowed user', () => {
    const r = routeMessage({ cfg, text: '/whoami', userId: '7', chatId: '7', username: 't' });
    assert.equal(r.ok, true);
    assert.match(r.reply, /user_id=7/);
  });

  it('rejects five-class even for allowed', () => {
    const r = routeMessage({ cfg, text: '请签名转账', userId: '7', chatId: '7' });
    assert.equal(r.code, 'five_class_reject');
  });

  it('dispatch requires arg and rejects five-class arg', () => {
    const a = routeMessage({ cfg, text: '/dispatch', userId: '7', chatId: '7' });
    assert.equal(a.code, 'dispatch_need_arg');
    const b = routeMessage({ cfg, text: '/dispatch 导出私钥', userId: '7', chatId: '7' });
    assert.equal(b.code, 'five_class_reject');
  });
});

describe('bootstrap commands', () => {
  it('limits commands', () => {
    assert.equal(bootstrapCommandAllowed('/whoami'), true);
    assert.equal(bootstrapCommandAllowed('/dispatch'), false);
  });
});

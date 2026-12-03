'use strict';
/** Telegram Mini App initData signature and freshness regression test. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-telegram-test-'));
process.env.DATA_DIR = dataDir;
process.env.BACKUP_REPO = '';
process.env.BACKUP_TOKEN = '';

const D = require('../lib/db');
const telegram = require('../lib/telegram');

function signedInitData(token, user, authDate) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    user: JSON.stringify(user)
  });
  const check = [...params.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  const secret = crypto.createHmac('sha256', token).update('WebAppData').digest();
  const hash = crypto.createHmac('sha256', secret).update(check).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

(async () => {
  try {
    await D.init();
    const token = '123456:telegram-miniapp-test-token';
    D.db().settings.telegram = { token, username: 'bullhorn_test_bot' };
    D.save();

    const now = Math.floor(Date.now() / 1000);
    const user = { id: 987654321, first_name: 'Test', username: 'bullhorn_test' };
    const valid = signedInitData(token, user, now);
    const verified = telegram.verifyWebAppInitData(valid);
    assert(verified && String(verified.user.id) === String(user.id), 'valid Telegram signature must verify');

    const tamperedParams = new URLSearchParams(valid);
    const changedUser = JSON.parse(tamperedParams.get('user'));
    changedUser.username = 'other_user';
    tamperedParams.set('user', JSON.stringify(changedUser));
    assert.strictEqual(telegram.verifyWebAppInitData(tamperedParams.toString()), null, 'tampered initData must fail');

    const stale = signedInitData(token, user, now - 25 * 60 * 60);
    assert.strictEqual(telegram.verifyWebAppInitData(stale), null, 'expired initData must fail');

    const future = signedInitData(token, user, now + 120);
    assert.strictEqual(telegram.verifyWebAppInitData(future), null, 'future-dated initData must fail');

    console.log('Telegram Mini App signature tests: 4 passed ✓');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });

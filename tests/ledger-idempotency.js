'use strict';
// Verifies that retrying a money movement with the same key cannot mutate a wallet twice.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-ledger-idem-'));
process.env.DATA_DIR = dir;
process.env.BACKUP_REPO = '';
process.env.BACKUP_TOKEN = '';
process.env.ADMIN_EMAIL = 'admin@example.test';
process.env.ADMIN_PASSWORD = 'Test-Only-Password-123!';
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-123456789';
const D = require('../lib/db');
try {
  D.load();
  const user = D.db().users.find(u => u.role !== 'admin') || D.db().users[0];
  const w0 = D.wallet(user.id, 'live');
  const start = w0.usd;
  D.creditWallet(user.id, 'live', 25, { type: 'deposit', idempotencyKey: 'test:deposit:1' });
  D.creditWallet(user.id, 'live', 25, { type: 'deposit', idempotencyKey: 'test:deposit:1' });
  assert.strictEqual(D.wallet(user.id, 'live', false).usd, start + 25, 'duplicate credit changed wallet twice');
  assert.strictEqual(D.filter('ledger', x => x.idempotencyKey === 'test:deposit:1').length, 1, 'duplicate credit created multiple ledger rows');
  assert.throws(() => D.creditWallet(user.id, 'live', 26, { type: 'deposit', idempotencyKey: 'test:deposit:1' }), /different ledger operation/);
  D.creditWallet(user.id, 'live', 40, { type: 'test-fund' });
  const beforeDebit = D.wallet(user.id, 'live', false).usd;
  D.debitWallet(user.id, 'live', 10, { type: 'withdrawal', idempotencyKey: 'test:withdrawal:1' });
  D.debitWallet(user.id, 'live', 10, { type: 'withdrawal', idempotencyKey: 'test:withdrawal:1' });
  assert.strictEqual(D.wallet(user.id, 'live', false).usd, beforeDebit - 10, 'duplicate debit changed wallet twice');
  assert.strictEqual(D.filter('ledger', x => x.idempotencyKey === 'test:withdrawal:1').length, 1, 'duplicate debit created multiple ledger rows');
  console.log('ledger idempotency: 5 assertions passed');
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

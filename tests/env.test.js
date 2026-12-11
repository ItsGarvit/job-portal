const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEnv, checkEnv } = require('../lib/env');

const good = { JWT_SECRET: 'x'.repeat(48) };

test('a minimal valid environment has no errors', () => {
  assert.deepEqual(validateEnv(good).errors, []);
});
test('missing, short and placeholder JWT_SECRET are errors', () => {
  assert.equal(validateEnv({}).errors.length, 1);
  assert.equal(validateEnv({ JWT_SECRET: 'short' }).errors.length, 1);
  assert.equal(validateEnv({ JWT_SECRET: 'change_this_to_a_long_random_string' }).errors.length, 1);
});
test('bad ports and proxy count are errors', () => {
  const { errors } = validateEnv({ ...good, PORT: 'abc', DB_PORT: '99999', SMTP_PORT: '0', TRUST_PROXY: 'yes' });
  assert.equal(errors.length, 4);
});
test('APP_URL must be an http(s) address', () => {
  assert.equal(validateEnv({ ...good, APP_URL: 'example.com' }).errors.length, 1);
  assert.equal(validateEnv({ ...good, APP_URL: 'ftp://example.com' }).errors.length, 1);
  assert.equal(validateEnv({ ...good, APP_URL: 'https://jobs.example.com' }).errors.length, 0);
});
test('production requires a public APP_URL and only warns about the rest', () => {
  const prod = { ...good, NODE_ENV: 'production' };
  assert.equal(validateEnv(prod).errors.length, 1);
  assert.equal(validateEnv({ ...prod, APP_URL: 'http://localhost:3000' }).errors.length, 1);
  const ok = validateEnv({ ...prod, APP_URL: 'https://jobs.example.com' });
  assert.equal(ok.errors.length, 0);
  assert.ok(ok.warnings.length >= 3); // SMTP_HOST, TRUST_PROXY, DB_PASSWORD
});
test('checkEnv exits with code 1 on errors and stays quiet on a good env', () => {
  const quiet = { warn() {}, error() {} };
  let code = null;
  checkEnv({ NODE_ENV: 'test' }, { exit: (c) => { code = c; }, log: quiet });
  assert.equal(code, 1);
  code = null;
  checkEnv({ ...good, NODE_ENV: 'test' }, { exit: (c) => { code = c; }, log: quiet });
  assert.equal(code, null);
});

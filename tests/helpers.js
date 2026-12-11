// Shared setup for the API tests. Importing this file (before server.js):
//  - puts the app in test mode with a valid JWT_SECRET,
//  - replaces the MySQL pool with an in-memory fake, so the tests need no database.
// Each test declares the rows the "database" returns for the queries it expects; an unexpected query throws,
// which shows up as a 500 and tells you exactly which SQL the route ran.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-'.padEnd(48, 'x');
delete process.env.TRUST_PROXY;

const jwt = require('jsonwebtoken');

const db = {
  rules: [],
  calls: [],
  async query(sql, args = []) {
    this.calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), args });
    for (const rule of this.rules) {
      if (rule.match.test(sql)) return typeof rule.result === 'function' ? rule.result(sql, args) : rule.result;
    }
    throw new Error(`Unexpected query in test: ${sql.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
  },
  // db.on(/regex/, result): newest rule wins. result is [rows] for a SELECT or [{ insertId, affectedRows }] for a write.
  on(match, result) { this.rules.unshift({ match, result }); return this; },
  reset() { this.rules = []; this.calls = []; },
  last(match) { return [...this.calls].reverse().find((c) => match.test(c.sql)); },
};

const poolPath = require.resolve('../db/pool');
require.cache[poolPath] = { id: poolPath, filename: poolPath, loaded: true, exports: { pool: db, config: {}, dbName: 'test' } };

const token = (user) => jwt.sign({ id: 1, name: 'Test', email: 't@example.com', role: 'seeker', ...user }, process.env.JWT_SECRET, { expiresIn: '1h' });
const seekerToken = (extra) => token({ id: 10, role: 'seeker', ...extra });
const employerToken = (extra) => token({ id: 20, role: 'employer', company_name: 'Acme', ...extra });
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

async function waitFor(condition, ms = 1000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (condition()) return true; await new Promise((r) => setTimeout(r, 10)); }
  return condition();
}
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms)); // for asserting that something did NOT happen

module.exports = { db, seekerToken, employerToken, bearer, waitFor, settle };

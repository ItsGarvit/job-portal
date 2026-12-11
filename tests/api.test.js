const { db, seekerToken, employerToken, bearer, waitFor, settle } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const { outbox } = require('../lib/mailer');

const RESUME_DIR = path.join(__dirname, '..', 'uploads', 'resumes');
const PDF = Buffer.from('%PDF-1.4\n% test resume\n');
const verified = () => db.on(/SELECT email_verified FROM users/, [[{ email_verified: 1 }]]);
const unverified = () => db.on(/SELECT email_verified FROM users/, [[{ email_verified: 0 }]]);

test.beforeEach(() => { db.reset(); outbox.length = 0; });

// ---------- basics ----------
test('serves the front end and sets security headers', async () => {
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-security-policy'], /default-src/);
});

test('unknown API routes return a JSON 404', async () => {
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'Not found.' });
});

// ---------- registration & login ----------
test('register validates its input', async () => {
  const post = (body) => request(app).post('/api/auth/register').send(body);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ name: 'A', email: 'not-an-email', password: 'abc12345', role: 'seeker' })).status, 400);
  assert.equal((await post({ name: 'A', email: 'a@x.com', password: 'short1', role: 'seeker' })).status, 400);
  assert.equal((await post({ name: 'A', email: 'a@x.com', password: 'onlyletters', role: 'seeker' })).status, 400);
  assert.equal((await post({ name: 'A', email: 'a@x.com', password: 'abc12345', role: 'admin' })).status, 400);
  const employer = await post({ name: 'A', email: 'a@x.com', password: 'abc12345', role: 'employer' });
  assert.equal(employer.status, 400);
  assert.match(employer.body.error, /company/i);
});

test('register rejects a duplicate email with 409', async () => {
  db.on(/SELECT id FROM users WHERE email/, [[{ id: 1 }]]);
  const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'a@x.com', password: 'abc12345', role: 'seeker' });
  assert.equal(res.status, 409);
});

test('register creates the account, returns a token and emails a verification link', async () => {
  db.on(/SELECT id FROM users WHERE email/, [[]])
    .on(/INSERT INTO users/, [{ insertId: 7 }])
    .on(/auth_tokens/, [{ affectedRows: 1 }]);
  const res = await request(app).post('/api/auth/register')
    .send({ name: 'Asha', email: 'ASHA@Example.com', password: 'abc12345', role: 'seeker' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.email, 'asha@example.com');
  assert.equal(res.body.user.email_verified, false);
  assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).id, 7);
  assert.ok(await waitFor(() => outbox.length === 1), 'verification email was not sent');
  assert.equal(outbox[0].to, 'asha@example.com');
  assert.match(outbox[0].text, /#\/verify-email\/[a-f0-9]{64}/);
});

test('login: wrong password and unknown email both give 401', async () => {
  const hash = bcrypt.hashSync('abc12345', 4);
  db.on(/SELECT \* FROM users WHERE email/, (sql, args) =>
    [args[0] === 'a@x.com' ? [{ id: 3, name: 'A', email: 'a@x.com', password_hash: hash, role: 'seeker', company_name: null, email_verified: 1 }] : []]);
  const wrong = await request(app).post('/api/auth/login').send({ email: 'a@x.com', password: 'wrongpass1' });
  const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@x.com', password: 'abc12345' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.error, unknown.body.error); // does not reveal which emails exist
});

test('login succeeds with the right password, and rejects non-string input', async () => {
  const hash = bcrypt.hashSync('abc12345', 4);
  db.on(/SELECT \* FROM users WHERE email/, [[{ id: 3, name: 'A', email: 'a@x.com', password_hash: hash, role: 'seeker', company_name: null, email_verified: 1 }]]);
  const ok = await request(app).post('/api/auth/login').send({ email: 'A@X.com', password: 'abc12345' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.email_verified, true);
  assert.equal(ok.body.user.password_hash, undefined);
  assert.equal(jwt.verify(ok.body.token, process.env.JWT_SECRET).role, 'seeker');
  const bad = await request(app).post('/api/auth/login').send({ email: { $ne: '' }, password: 'x' });
  assert.equal(bad.status, 400);
});

test('forgot-password gives the same answer whether or not the account exists', async () => {
  db.on(/SELECT id, name, email FROM users WHERE email/, [[]]);
  const res = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@x.com' });
  assert.equal(res.status, 200);
  await settle();
  assert.equal(outbox.length, 0);
});

// ---------- access control ----------
test('protected routes need a valid token', async () => {
  assert.equal((await request(app).get('/api/auth/me')).status, 401);
  assert.equal((await request(app).get('/api/auth/me').set(bearer('garbage'))).status, 401);
  assert.equal((await request(app).get('/api/saved-jobs')).status, 401);
});

test('roles are enforced', async () => {
  const jobBody = { title: 'Dev', description: 'Build', location: 'Bhopal' };
  assert.equal((await request(app).post('/api/jobs').set(bearer(seekerToken())).send(jobBody)).status, 403);
  assert.equal((await request(app).get('/api/saved-jobs').set(bearer(employerToken()))).status, 403);
  assert.equal((await request(app).get('/api/jobs/mine').set(bearer(seekerToken()))).status, 403);
});

test('an unverified employer cannot post a job', async () => {
  unverified();
  const res = await request(app).post('/api/jobs').set(bearer(employerToken()))
    .send({ title: 'Dev', description: 'Build', location: 'Bhopal' });
  assert.equal(res.status, 403);
  assert.match(res.body.error, /verify/i);
});

// ---------- jobs ----------
test('a verified employer can post a job, and bad input is rejected', async () => {
  verified();
  db.on(/INSERT INTO jobs/, [{ insertId: 5 }]);
  const post = (body) => request(app).post('/api/jobs').set(bearer(employerToken())).send(body);
  const ok = await post({ title: 'Dev', description: 'Build', location: 'Bhopal', salary_min: 300000, salary_max: 600000 });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.id, 5);
  assert.equal((await post({ title: 'Dev', description: 'Build' })).status, 400);
  assert.equal((await post({ title: 'Dev', description: 'Build', location: 'X', job_type: 'weekend' })).status, 400);
  assert.equal((await post({ title: 'Dev', description: 'Build', location: 'X', salary_min: 9, salary_max: 1 })).status, 400);
});

test('job search returns a paginated list', async () => {
  db.on(/COUNT\(\*\)/, [[{ total: 2 }]]).on(/SELECT j\.\* FROM jobs j/, [[{ id: 1, title: 'A' }, { id: 2, title: 'B' }]]);
  const res = await request(app).get('/api/jobs');
  assert.equal(res.status, 200);
  assert.equal(res.body.jobs.length, 2);
  assert.deepEqual([res.body.page, res.body.limit, res.body.total, res.body.totalPages], [1, 10, 2, 1]);
});

test('job search clamps a page past the end to the last page', async () => {
  db.on(/COUNT\(\*\)/, [[{ total: 25 }]]).on(/SELECT j\.\* FROM jobs j/, [[]]);
  const res = await request(app).get('/api/jobs?page=99&limit=10');
  assert.equal(res.body.page, 3);
  assert.deepEqual(db.last(/SELECT j\.\*/).args.slice(-2), [10, 20]); // LIMIT 10 OFFSET 20
});

test('job search validates numeric filters', async () => {
  assert.equal((await request(app).get('/api/jobs?min_salary=abc')).status, 400);
  assert.equal((await request(app).get('/api/jobs?posted_within=0')).status, 400);
  assert.equal((await request(app).get('/api/jobs?posted_within=999')).status, 400);
});

test('keyword search uses FULLTEXT, and falls back to LIKE for short words', async () => {
  db.on(/COUNT\(\*\)/, [[{ total: 0 }]]).on(/SELECT j\.\* FROM jobs j/, [[]]);
  await request(app).get('/api/jobs?q=react');
  assert.match(db.last(/COUNT/).sql, /MATCH\(/);
  assert.ok(db.last(/COUNT/).args.includes('+react*'));
  db.calls = [];
  await request(app).get('/api/jobs?q=qa');
  assert.match(db.last(/COUNT/).sql, /LIKE/);
  assert.doesNotMatch(db.last(/COUNT/).sql, /MATCH\(/);
});

test('LIKE wildcards typed by the user are escaped', async () => {
  db.on(/COUNT\(\*\)/, [[{ total: 0 }]]).on(/SELECT j\.\* FROM jobs j/, [[]]);
  await request(app).get('/api/jobs?location=50%25');
  assert.ok(db.last(/COUNT/).args.includes('%50!%%'));
});

test('job detail: 404 when missing; seekers also get already_applied / already_saved', async () => {
  db.on(/FROM jobs j JOIN users u ON u\.id = j\.employer_id WHERE j\.id/, [[]]);
  assert.equal((await request(app).get('/api/jobs/999')).status, 404);
  db.reset();
  db.on(/FROM jobs j JOIN users u ON u\.id = j\.employer_id WHERE j\.id/, [[{ id: 1, title: 'Dev', company_name: 'Acme' }]])
    .on(/FROM applications WHERE job_id/, [[]])
    .on(/FROM saved_jobs/, [[{ 1: 1 }]]);
  const res = await request(app).get('/api/jobs/1').set(bearer(seekerToken()));
  assert.equal(res.status, 200);
  assert.equal(res.body.already_applied, false);
  assert.equal(res.body.already_saved, true);
});

// ---------- applying ----------
const applyFields = (req) => req
  .field('applicant_name', 'Asha Verma').field('applicant_email', 'asha@example.com')
  .field('phone', '+91 98765 43210').field('location', 'Bhopal').field('cover_letter', 'Hello');

test('apply: a resume is required, and only real PDF/DOCX files are accepted', async () => {
  verified();
  const url = '/api/jobs/1/apply';
  const none = await applyFields(request(app).post(url).set(bearer(seekerToken())));
  assert.equal(none.status, 400);
  const txt = await applyFields(request(app).post(url).set(bearer(seekerToken())))
    .attach('resume', Buffer.from('hello'), { filename: 'cv.txt', contentType: 'text/plain' });
  assert.equal(txt.status, 400);
  const before = fs.readdirSync(RESUME_DIR);
  const fake = await applyFields(request(app).post(url).set(bearer(seekerToken())))
    .attach('resume', Buffer.from('this is not a pdf'), { filename: 'cv.pdf', contentType: 'application/pdf' });
  assert.equal(fake.status, 400);
  assert.match(fake.body.error, /valid PDF or DOCX/);
  assert.deepEqual(fs.readdirSync(RESUME_DIR), before, 'rejected upload must not be left on disk');
});

test('apply: validates the contact details', async () => {
  verified();
  const res = await request(app).post('/api/jobs/1/apply').set(bearer(seekerToken()))
    .field('applicant_name', 'Asha').field('applicant_email', 'asha@example.com')
    .field('phone', 'abc').field('location', 'Bhopal')
    .attach('resume', PDF, { filename: 'cv.pdf', contentType: 'application/pdf' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /phone/i);
});

test('apply: success stores the application and emails the employer', async () => {
  verified();
  db.on(/FROM jobs WHERE id=\? AND status='open'/, [[{ id: 1 }]])
    .on(/INSERT INTO applications/, [{ insertId: 1 }])
    .on(/FROM jobs j JOIN users e ON e\.id = j\.employer_id/, [[{ job_id: 1, title: 'Dev', employer_email: 'boss@acme.com', employer_name: 'Boss' }]]);
  const res = await applyFields(request(app).post('/api/jobs/1/apply').set(bearer(seekerToken())))
    .attach('resume', PDF, { filename: 'cv.pdf', contentType: 'application/pdf' });
  const stored = db.last(/INSERT INTO applications/)?.args[6];
  try {
    assert.equal(res.status, 201);
    assert.ok(stored && fs.existsSync(path.join(RESUME_DIR, stored)), 'resume should be saved');
    assert.ok(await waitFor(() => outbox.length === 1), 'employer email was not sent');
    assert.equal(outbox[0].to, 'boss@acme.com');
    assert.match(outbox[0].subject, /New application for Dev/);
  } finally {
    if (stored) fs.rmSync(path.join(RESUME_DIR, stored), { force: true });
  }
});

test('apply: a second application to the same job gives 409 and leaves no file behind', async () => {
  verified();
  db.on(/FROM jobs WHERE id=\? AND status='open'/, [[{ id: 1 }]])
    .on(/INSERT INTO applications/, () => { throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }); });
  const before = fs.readdirSync(RESUME_DIR);
  const res = await applyFields(request(app).post('/api/jobs/1/apply').set(bearer(seekerToken())))
    .attach('resume', PDF, { filename: 'cv.pdf', contentType: 'application/pdf' });
  assert.equal(res.status, 409);
  assert.deepEqual(fs.readdirSync(RESUME_DIR), before);
});

// ---------- application status ----------
const before = (status) => [[{ status, applicant_email: 'asha@example.com', applicant_name: 'Asha', title: 'Dev', company_name: 'Acme' }]];

test('status update: rejects unknown statuses and applications the employer does not own', async () => {
  const patch = (status) => request(app).patch('/api/applications/1/status').set(bearer(employerToken())).send({ status });
  assert.equal((await patch('bogus')).status, 400);
  db.on(/SELECT a\.status, COALESCE/, [[]]);
  assert.equal((await patch('hired')).status, 404);
});

test('status update: a real change emails the applicant; the same status does not', async () => {
  db.on(/SELECT a\.status, COALESCE/, before('applied')).on(/UPDATE applications a JOIN jobs j/, [{ affectedRows: 1 }]);
  const patch = (status) => request(app).patch('/api/applications/1/status').set(bearer(employerToken())).send({ status });
  assert.equal((await patch('shortlisted')).status, 200);
  assert.ok(await waitFor(() => outbox.length === 1));
  assert.equal(outbox[0].to, 'asha@example.com');
  assert.match(outbox[0].text, /shortlisted/);
  outbox.length = 0;
  assert.equal((await patch('applied')).status, 200); // unchanged
  await settle();
  assert.equal(outbox.length, 0);
});

test('NOTIFY_EMAILS=off silences notification emails', async () => {
  process.env.NOTIFY_EMAILS = 'off';
  try {
    db.on(/SELECT a\.status, COALESCE/, before('applied')).on(/UPDATE applications a JOIN jobs j/, [{ affectedRows: 1 }]);
    const res = await request(app).patch('/api/applications/1/status').set(bearer(employerToken())).send({ status: 'hired' });
    assert.equal(res.status, 200);
    await settle();
    assert.equal(outbox.length, 0);
  } finally { delete process.env.NOTIFY_EMAILS; }
});

test('withdraw: allowed while open, blocked once hired or rejected', async () => {
  db.on(/SELECT status, resume_path FROM applications/, [[{ status: 'hired', resume_path: null }]]);
  assert.equal((await request(app).delete('/api/applications/1').set(bearer(seekerToken()))).status, 409);
  db.reset();
  db.on(/SELECT status, resume_path FROM applications/, [[{ status: 'applied', resume_path: null }]])
    .on(/DELETE FROM applications/, [{ affectedRows: 1 }]);
  assert.equal((await request(app).delete('/api/applications/1').set(bearer(seekerToken()))).status, 200);
});

// ---------- saved jobs ----------
test('saving a job: 404 for an unknown job, idempotent otherwise', async () => {
  db.on(/SELECT id FROM jobs WHERE id=\?/, [[]]);
  assert.equal((await request(app).put('/api/jobs/9/save').set(bearer(seekerToken()))).status, 404);
  db.reset();
  db.on(/SELECT id FROM jobs WHERE id=\?/, [[{ id: 9 }]]).on(/INSERT IGNORE INTO saved_jobs/, [{ affectedRows: 0 }]);
  const res = await request(app).put('/api/jobs/9/save').set(bearer(seekerToken()));
  assert.deepEqual(res.body, { ok: true, saved: true });
});

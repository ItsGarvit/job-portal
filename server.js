require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { pool } = require('./db/pool');
const { sendMail } = require('./lib/mailer');
const { checkEnv } = require('./lib/env');

// Fail fast on a missing or invalid .env (weak JWT_SECRET, bad ports, wrong APP_URL, ...). See lib/env.js.
checkEnv();
const JWT_SECRET = process.env.JWT_SECRET;

const app = express();
if (/^\d+$/.test(process.env.TRUST_PROXY || '')) app.set('trust proxy', Number(process.env.TRUST_PROXY));
const RESUME_DIR = path.join(__dirname, 'uploads', 'resumes');
const MAX_RESUME_SIZE = 5 * 1024 * 1024;
const RESUME_MIME_TYPES = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
app.use(helmet({
  // 'upgrade-insecure-requests' breaks plain-http localhost in some browsers; keep helmet's other defaults.
  contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': null } },
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const resumeUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, callback) =>
      fs.mkdir(RESUME_DIR, { recursive: true }, (error) => callback(error, RESUME_DIR)),
    filename: (req, file, callback) =>
      callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: MAX_RESUME_SIZE, files: 1, fields: 6, parts: 7, fieldSize: 10000 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, RESUME_MIME_TYPES[extension] === file.mimetype);
  },
});

// ---------- helpers ----------
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const intOrNull = (v) => (v === '' || v == null ? null : Number.isFinite(+v) && +v >= 0 ? Math.floor(+v) : NaN);
const JOB_TYPES = ['full-time', 'part-time', 'contract', 'internship'];
const WORK_MODES = ['onsite', 'hybrid', 'remote'];
// Escape LIKE wildcards so a search for "100%" or "_" matches those literal characters (used with ESCAPE '!').
const escapeLike = (v) => v.replace(/[!%_]/g, '!$&');
// Words InnoDB ignores in FULLTEXT indexes (its default stopword list). Requiring one would match nothing.
const FT_STOPWORDS = new Set(['a','about','an','are','as','at','be','by','com','de','en','for','from','how','i','in',
  'is','it','la','of','on','or','that','the','this','to','was','what','when','where','who','will','with','und','www']);
const FT_MIN_TOKEN = 3; // InnoDB's default innodb_ft_min_token_size (MariaDB: 2, so 3 is safe for both)
// Turn a search box string into a safe BOOLEAN MODE query ("+react* +develop*"), or null when FULLTEXT can't
// handle it (a very short word like "qa"/"c++", or non-ASCII text). The caller then falls back to LIKE.
function fulltextQuery(q) {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length || words.some((w) => !/^[a-z0-9]+$/.test(w) || w.length < FT_MIN_TOKEN && !FT_STOPWORDS.has(w))) return null;
  const terms = words.filter((w) => !FT_STOPWORDS.has(w));
  return terms.length ? terms.map((w) => `+${w}*`).join(' ') : null;
}
// "Posted within" choices (days) and sort orders for the job search. Salary sorts use the top of the range when
// there is one, and always put jobs with no salary listed last.
const POSTED_WITHIN_MAX_DAYS = 365;
const JOB_SORTS = {
  newest: 'j.created_at DESC, j.id DESC',
  oldest: 'j.created_at ASC, j.id ASC',
  salary_high: 'COALESCE(j.salary_max, j.salary_min) IS NULL, COALESCE(j.salary_max, j.salary_min) DESC, j.created_at DESC, j.id DESC',
  salary_low: 'COALESCE(j.salary_min, j.salary_max) IS NULL, COALESCE(j.salary_min, j.salary_max) ASC, j.created_at DESC, j.id DESC',
};
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
// Parse a positive integer query parameter; anything missing, non-numeric or < 1 falls back to the default.
const pageParam = (v, fallback, max) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : fallback;
};

function passwordError(p) {
  if (typeof p !== 'string' || !p) return 'Password is required.';
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (Buffer.byteLength(p, 'utf8') > 72) return 'Password is too long (bcrypt only uses the first 72 bytes).';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Password must include at least one letter and one number.';
  return null;
}

const limiterDefaults = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many attempts. Please wait a while and try again.' },
};
// Only failed logins count, so normal users are never locked out by successful sign-ins.
const loginLimiter = rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true });
const registerLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 60 * 1000, limit: 10 });
// Each of these sends an email or tests a secret link, so keep them tight.
const emailLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 60 * 1000, limit: 5 });
const tokenLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 60 * 1000, limit: 20 });

function handleResumeUpload(req, res, next) {
  resumeUpload.single('resume')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Resume must be 5 MB or smaller.'
        : 'Upload one PDF or DOCX resume and keep application fields within their limits.';
      return bad(res, message);
    }
    next(error);
  });
}

async function removeResumeUpload(file) {
  if (!file) return;
  try {
    await fs.promises.unlink(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// Best-effort delete of a stored resume by its saved filename; never throws (a leftover file must not fail a request).
async function removeStoredResume(storedPath) {
  if (!storedPath) return;
  const filename = path.basename(storedPath);
  if (filename !== storedPath) return;
  try {
    await fs.promises.unlink(path.join(RESUME_DIR, filename));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not remove resume file:', filename, error.message);
  }
}

async function hasValidResumeSignature(file) {
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const signature = Buffer.alloc(5);
    const { bytesRead } = await handle.read(signature, 0, signature.length, 0);
    if (file.mimetype === RESUME_MIME_TYPES['.pdf']) {
      return bytesRead >= 5 && signature.toString('ascii', 0, 5) === '%PDF-';
    }
    return bytesRead >= 4 && signature.toString('hex', 0, 4) === '504b0304';
  } finally {
    await handle.close();
  }
}

function safeOriginalFilename(filename) {
  return path.basename(filename.replace(/\\/g, '/')).replace(/[\r\n]/g, '').slice(0, 255) || 'resume';
}

function auth(required = true) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return required ? bad(res, 'Please log in first.', 401) : next();
    try { req.user = jwt.verify(token, JWT_SECRET); next(); }
    catch { return bad(res, 'Session expired. Please log in again.', 401); }
  };
}
const role = (r) => (req, res, next) =>
  req.user.role === r ? next() : bad(res, `Only ${r}s can do this.`, 403);

// ---------- email verification & password reset ----------
// A random token is emailed as a link; only its SHA-256 hash is stored, so a database leak can't be used to reset accounts.
const TOKEN_MINUTES = { verify: 24 * 60, reset: 60 };
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const appUrl = () => (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');

async function issueToken(userId, purpose) {
  const token = crypto.randomBytes(32).toString('hex');
  // A new link replaces any older unused one; long-expired rows are swept out at the same time.
  await pool.query("DELETE FROM auth_tokens WHERE (user_id = ? AND purpose = ?) OR expires_at < NOW() - INTERVAL 7 DAY", [userId, purpose]);
  await pool.query(
    'INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
    [userId, purpose, sha256(token), TOKEN_MINUTES[purpose]]);
  return token;
}

// Marks the token used and returns its user id, or null if it is unknown, expired or already used.
// The UPDATE is the check, so two simultaneous requests can never both use the same link.
async function consumeToken(token, purpose) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = sha256(token);
  const [out] = await pool.query(
    'UPDATE auth_tokens SET used_at = NOW() WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > NOW()',
    [hash, purpose]);
  if (!out.affectedRows) return null;
  const [[row]] = await pool.query('SELECT user_id FROM auth_tokens WHERE token_hash = ?', [hash]);
  return row.user_id;
}

async function sendVerificationEmail(user) {
  const token = await issueToken(user.id, 'verify');
  await sendMail({
    to: user.email,
    subject: 'Verify your email for Job Portal',
    text: `Hi ${user.name},\n\nConfirm your email address to apply for jobs or post listings:\n\n${appUrl()}/#/verify-email/${token}\n\nThis link works for 24 hours. If you didn't create an account, ignore this email.`,
  });
}

async function sendResetEmail(user) {
  const token = await issueToken(user.id, 'reset');
  await sendMail({
    to: user.email,
    subject: 'Reset your Job Portal password',
    text: `Hi ${user.name},\n\nSomeone asked to reset your password. Choose a new one here:\n\n${appUrl()}/#/reset-password/${token}\n\nThis link works for 1 hour and can be used once. If you didn't ask for this, ignore this email; your password stays the same.`,
  });
}

// Applying for jobs and posting jobs need a confirmed email address. Checked in the database (not the JWT) so
// verifying takes effect immediately.
const requireVerified = wrap(async (req, res, next) => {
  const [rows] = await pool.query('SELECT email_verified FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0]) return bad(res, 'Account not found. Please log in again.', 401);
  if (!rows[0].email_verified) return bad(res, 'Please verify your email address first. Check your inbox for the link, or resend it from the banner at the top.', 403);
  next();
});

// ---------- notification emails ----------
// Sent after the response, so a slow or broken mail server never fails (or delays) an application or status change.
// Set NOTIFY_EMAILS=off to turn them off. Only the minimum is included: no phone number, cover letter or resume.
const notificationsOn = () => !/^(off|false|0|no)$/i.test(process.env.NOTIFY_EMAILS || '');
const oneLine = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
function notify(label, mail) {
  if (!notificationsOn() || !mail.to) return;
  sendMail(mail).catch((e) => console.error(`Could not send ${label} email:`, e.message));
}

function notifyNewApplication(application) {
  const { employer_email, employer_name, job_id, title, applicant_name } = application;
  notify('new-application', {
    to: employer_email,
    subject: `New application for ${oneLine(title)}`.slice(0, 200),
    text: `Hi ${oneLine(employer_name)},\n\n${oneLine(applicant_name)} has applied for "${oneLine(title)}".\n\nReview the applicant, download the resume and update their status here:\n\n${appUrl()}/#/applicants/${job_id}\n\nYou are receiving this because you posted this job on Job Portal.`,
  });
}

const STATUS_MESSAGES = {
  shortlisted: 'Good news: the employer has shortlisted your application. They may contact you soon, so keep an eye on your email and phone.',
  hired: 'Congratulations! The employer has marked you as hired for this role. They will contact you with the next steps.',
  rejected: 'Thank you for your interest. The employer has decided not to move forward with your application this time. We wish you the best with your search.',
};

function notifyStatusChange(application, status) {
  if (!STATUS_MESSAGES[status]) return; // moving an application back to "applied" is not worth an email
  const { applicant_email, applicant_name, title, company_name } = application;
  notify('status-change', {
    to: applicant_email,
    subject: `Update on your application for ${oneLine(title)}`.slice(0, 200),
    text: `Hi ${oneLine(applicant_name)},\n\nYour application for "${oneLine(title)}" at ${oneLine(company_name)} has a new status: ${status}.\n\n${STATUS_MESSAGES[status]}\n\nYou can follow all your applications here:\n\n${appUrl()}/#/applications`,
  });
}

// ---------- auth ----------
app.post('/api/auth/register', registerLimiter, wrap(async (req, res) => {
  if (['name', 'email', 'password'].some((k) => typeof req.body[k] !== 'string')) {
    return bad(res, 'Name, email and password are required.');
  }
  const name = clean(req.body.name), email = clean(req.body.email)?.toLowerCase();
  const { password, role: r } = req.body;
  const company = clean(req.body.company_name);
  if (!name || !email || !password) return bad(res, 'Name, email and password are required.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'Enter a valid email address.');
  const pwError = passwordError(password);
  if (pwError) return bad(res, pwError);
  if (!['seeker', 'employer'].includes(r)) return bad(res, 'Choose a role.');
  if (r === 'employer' && !company) return bad(res, 'Company name is required for employers.');
  const [dup] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  if (dup.length) return bad(res, 'An account with this email already exists.', 409);
  const hash = await bcrypt.hash(password, 10);
  const [out] = await pool.query(
    'INSERT INTO users (name, email, password_hash, role, company_name) VALUES (?,?,?,?,?)',
    [name, email, hash, r, r === 'employer' ? company : null]);
  const user = { id: out.insertId, name, email, role: r, company_name: r === 'employer' ? company : null };
  sendVerificationEmail(user).catch((e) => console.error('Could not send verification email:', e.message));
  res.status(201).json({ token: jwt.sign(user, JWT_SECRET, { expiresIn: '7d' }), user: { ...user, email_verified: false } });
}));

app.post('/api/auth/login', loginLimiter, wrap(async (req, res) => {
  if (typeof req.body.email !== 'string' || typeof req.body.password !== 'string') {
    return bad(res, 'Email and password are required.');
  }
  const email = clean(req.body.email)?.toLowerCase(), password = req.body.password;
  if (!email || !password) return bad(res, 'Email and password are required.');
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return bad(res, 'Wrong email or password.', 401);
  const user = { id: u.id, name: u.name, email: u.email, role: u.role, company_name: u.company_name };
  res.json({ token: jwt.sign(user, JWT_SECRET, { expiresIn: '7d' }), user: { ...user, email_verified: !!u.email_verified } });
}));

// The current account, straight from the database (so email_verified is always up to date).
app.get('/api/auth/me', auth(), wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, email, role, company_name, email_verified FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0]) return bad(res, 'Account not found. Please log in again.', 401);
  res.json({ user: { ...rows[0], email_verified: !!rows[0].email_verified } });
}));

app.post('/api/auth/verify-email', tokenLimiter, wrap(async (req, res) => {
  const userId = await consumeToken(req.body.token, 'verify');
  if (!userId) return bad(res, 'This verification link is invalid or has expired. Log in and request a new one.');
  await pool.query('UPDATE users SET email_verified = 1 WHERE id = ?', [userId]);
  res.json({ ok: true });
}));

app.post('/api/auth/resend-verification', auth(), emailLimiter, wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, email, email_verified FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0]) return bad(res, 'Account not found. Please log in again.', 401);
  if (rows[0].email_verified) return res.json({ ok: true, already_verified: true });
  await sendVerificationEmail(rows[0]);
  res.json({ ok: true });
}));

// Always answers the same way, whether or not the email has an account, so it can't be used to find out who is registered.
app.post('/api/auth/forgot-password', emailLimiter, wrap(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'Enter a valid email address.');
  res.json({ ok: true, message: 'If an account exists for that email, a reset link is on its way. It works for 1 hour.' });
  // Work happens after the response so a reply's timing doesn't reveal whether the account exists.
  try {
    const [rows] = await pool.query('SELECT id, name, email FROM users WHERE email = ?', [email]);
    if (rows[0]) await sendResetEmail(rows[0]);
  } catch (e) { console.error('Could not send reset email:', e.message); }
}));

app.post('/api/auth/reset-password', tokenLimiter, wrap(async (req, res) => {
  const pwError = passwordError(req.body.password);
  if (pwError) return bad(res, pwError);
  const userId = await consumeToken(req.body.token, 'reset');
  if (!userId) return bad(res, 'This reset link is invalid or has expired. Request a new one.');
  const hash = await bcrypt.hash(req.body.password, 10);
  // Following the emailed link also proves the person controls the inbox, so the address counts as verified.
  await pool.query('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?', [hash, userId]);
  await pool.query("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'reset'", [userId]);
  res.json({ ok: true });
}));

// ---------- jobs ----------
app.get('/api/jobs', wrap(async (req, res) => {
  const where = ["j.status = 'open'"], args = [];
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const location = typeof req.query.location === 'string' ? req.query.location.trim() : '';
  let relevance = null; // set when FULLTEXT is used, so best matches are listed first
  if (q) {
    const ft = fulltextQuery(q);
    if (ft) {
      relevance = 'MATCH(j.title, j.description, j.company_name) AGAINST(? IN BOOLEAN MODE)';
      where.push(relevance); args.push(ft);
    } else {
      // Fallback for queries FULLTEXT can't index (short words, symbols, non-ASCII): the old substring search.
      where.push("(j.title LIKE ? ESCAPE '!' OR j.description LIKE ? ESCAPE '!' OR j.company_name LIKE ? ESCAPE '!')");
      const like = `%${escapeLike(q)}%`; args.push(like, like, like);
    }
  }
  if (location) { where.push("j.location LIKE ? ESCAPE '!'"); args.push(`%${escapeLike(location)}%`); }
  if (JOB_TYPES.includes(req.query.type)) { where.push('j.job_type = ?'); args.push(req.query.type); }
  if (WORK_MODES.includes(req.query.work_mode)) { where.push('j.work_mode = ?'); args.push(req.query.work_mode); }
  // Minimum salary: keep jobs whose pay can reach the amount (top of the range, or the single figure listed).
  // Jobs with no salary listed are left out, since there is nothing to compare.
  if (req.query.min_salary != null && req.query.min_salary !== '') {
    const minSalary = /^\d{1,9}$/.test(String(req.query.min_salary)) ? Number(req.query.min_salary) : NaN;
    if (Number.isNaN(minSalary)) return bad(res, 'Minimum salary must be a whole number.');
    if (minSalary > 0) { where.push('COALESCE(j.salary_max, j.salary_min) >= ?'); args.push(minSalary); }
  }
  if (req.query.posted_within != null && req.query.posted_within !== '') {
    const days = /^\d{1,3}$/.test(String(req.query.posted_within)) ? Number(req.query.posted_within) : NaN;
    if (!(days >= 1 && days <= POSTED_WITHIN_MAX_DAYS)) return bad(res, `"Posted within" must be between 1 and ${POSTED_WITHIN_MAX_DAYS} days.`);
    where.push('j.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)'); args.push(days);
  }
  // Sort: "relevance" only exists for keyword searches (and is their default); anything unknown falls back to the default.
  const sort = typeof req.query.sort === 'string' ? req.query.sort : '';
  const orderSql = sort === 'relevance' && relevance ? `${relevance} DESC, ${JOB_SORTS.newest}`
    : JOB_SORTS[sort] || (relevance ? `${relevance} DESC, ${JOB_SORTS.newest}` : JOB_SORTS.newest);
  const usesRelevance = orderSql.includes('MATCH(');
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM jobs j WHERE ${whereSql}`, args);
  const limit = pageParam(req.query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  // A page past the end (e.g. after jobs were closed) is clamped to the last page instead of returning nothing.
  const page = Math.min(pageParam(req.query.page, 1, Number.MAX_SAFE_INTEGER), totalPages);
  const [jobs] = await pool.query(
    `SELECT j.* FROM jobs j WHERE ${whereSql}
     ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
    [...args, ...(usesRelevance ? [args[0]] : []), limit, (page - 1) * limit]);
  res.json({ jobs, page, limit, total, totalPages });
}));

app.get('/api/jobs/mine', auth(), role('employer'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT j.*, COALESCE(c.total, 0) AS applicant_count, COALESCE(c.applied, 0) AS applied_count,
            COALESCE(c.shortlisted, 0) AS shortlisted_count, COALESCE(c.rejected, 0) AS rejected_count, COALESCE(c.hired, 0) AS hired_count
     FROM jobs j
     LEFT JOIN (SELECT job_id, COUNT(*) AS total, SUM(status = 'applied') AS applied, SUM(status = 'shortlisted') AS shortlisted,
                       SUM(status = 'rejected') AS rejected, SUM(status = 'hired') AS hired
                FROM applications GROUP BY job_id) c ON c.job_id = j.id
     WHERE j.employer_id = ? ORDER BY j.created_at DESC, j.id DESC`, [req.user.id]);
  // SUM() comes back as a string from MySQL; make every count a real number.
  res.json(rows.map((r) => ({ ...r, applicant_count: +r.applicant_count, applied_count: +r.applied_count,
    shortlisted_count: +r.shortlisted_count, rejected_count: +r.rejected_count, hired_count: +r.hired_count })));
}));

app.get('/api/jobs/:id', auth(false), wrap(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT j.*, u.company_name FROM jobs j JOIN users u ON u.id = j.employer_id WHERE j.id = ?', [req.params.id]);
  if (!rows[0]) return bad(res, 'Job not found.', 404);
  const job = rows[0];
  if (req.user?.role === 'seeker') {
    const [a] = await pool.query('SELECT id FROM applications WHERE job_id=? AND seeker_id=?', [job.id, req.user.id]);
    job.already_applied = a.length > 0;
    const [sv] = await pool.query('SELECT 1 FROM saved_jobs WHERE job_id=? AND user_id=?', [job.id, req.user.id]);
    job.already_saved = sv.length > 0;
  }
  res.json(job);
}));

function validateJob(b) {
  if (['title', 'description', 'location'].some((k) => typeof b[k] !== 'string')) {
    return { error: 'Title, description and location are required.' };
  }
  const j = {
    title: clean(b.title), description: clean(b.description), location: clean(b.location),
    job_type: b.job_type || 'full-time', work_mode: b.work_mode || 'onsite', salary_min: intOrNull(b.salary_min), salary_max: intOrNull(b.salary_max),
  };
  if (!j.title || !j.description || !j.location) return { error: 'Title, description and location are required.' };
  if (!JOB_TYPES.includes(j.job_type)) return { error: 'Invalid job type.' };
  if (!WORK_MODES.includes(j.work_mode)) return { error: 'Invalid work mode.' };
  if (Number.isNaN(j.salary_min) || Number.isNaN(j.salary_max)) return { error: 'Salary must be a positive number.' };
  if (j.salary_min != null && j.salary_max != null && j.salary_min > j.salary_max)
    return { error: 'Minimum salary cannot be higher than maximum salary.' };
  return { job: j };
}

app.post('/api/jobs', auth(), role('employer'), requireVerified, wrap(async (req, res) => {
  const { job, error } = validateJob(req.body);
  if (error) return bad(res, error);
  const [out] = await pool.query(
    'INSERT INTO jobs (employer_id,company_name,title,description,location,job_type,work_mode,salary_min,salary_max) VALUES (?,(SELECT company_name FROM users WHERE id=?),?,?,?,?,?,?,?)',
    [req.user.id, req.user.id, job.title, job.description, job.location, job.job_type, job.work_mode, job.salary_min, job.salary_max]);
  res.status(201).json({ id: out.insertId });
}));

app.put('/api/jobs/:id', auth(), role('employer'), wrap(async (req, res) => {
  const { job, error } = validateJob(req.body);
  if (error) return bad(res, error);
  const status = req.body.status === 'closed' ? 'closed' : 'open';
  const [out] = await pool.query(
    `UPDATE jobs SET title=?,description=?,location=?,job_type=?,work_mode=?,salary_min=?,salary_max=?,status=?
     WHERE id=? AND employer_id=?`,
    [job.title, job.description, job.location, job.job_type, job.work_mode, job.salary_min, job.salary_max, status, req.params.id, req.user.id]);
  if (!out.affectedRows) return bad(res, 'Job not found.', 404);
  res.json({ ok: true });
}));

app.patch('/api/jobs/:id/status', auth(), role('employer'), wrap(async (req, res) => {
  if (!['open', 'closed'].includes(req.body.status)) return bad(res, 'Invalid status.');
  const [out] = await pool.query('UPDATE jobs SET status=? WHERE id=? AND employer_id=?',
    [req.body.status, req.params.id, req.user.id]);
  if (!out.affectedRows) return bad(res, 'Job not found.', 404);
  res.json({ ok: true });
}));

app.delete('/api/jobs/:id', auth(), role('employer'), wrap(async (req, res) => {
  // Collect resume filenames first: the database rows are removed by ON DELETE CASCADE, the files are not.
  const [files] = await pool.query(
    `SELECT a.resume_path FROM applications a JOIN jobs j ON j.id = a.job_id
     WHERE j.id = ? AND j.employer_id = ? AND a.resume_path IS NOT NULL`,
    [req.params.id, req.user.id]);
  const [out] = await pool.query('DELETE FROM jobs WHERE id=? AND employer_id=?', [req.params.id, req.user.id]);
  if (!out.affectedRows) return bad(res, 'Job not found.', 404);
  await Promise.all(files.map((f) => removeStoredResume(f.resume_path)));
  res.json({ ok: true });
}));

// ---------- saved jobs ----------
// Newest bookmark first. Closed jobs stay in the list (marked closed) so a saved job doesn't silently vanish.
app.get('/api/saved-jobs', auth(), role('seeker'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT j.id, j.title, j.location, j.job_type, j.work_mode, j.salary_min, j.salary_max, j.status, j.created_at,
            u.company_name, s.created_at AS saved_at
     FROM saved_jobs s JOIN jobs j ON j.id = s.job_id JOIN users u ON u.id = j.employer_id
     WHERE s.user_id = ? ORDER BY s.created_at DESC, j.id DESC`, [req.user.id]);
  res.json(rows);
}));

// Saving twice is harmless, so these are idempotent (PUT to save, DELETE to remove).
app.put('/api/jobs/:id/save', auth(), role('seeker'), wrap(async (req, res) => {
  const [jobs] = await pool.query('SELECT id FROM jobs WHERE id=?', [req.params.id]);
  if (!jobs[0]) return bad(res, 'Job not found.', 404);
  await pool.query('INSERT IGNORE INTO saved_jobs (user_id, job_id) VALUES (?, ?)', [req.user.id, jobs[0].id]);
  res.json({ ok: true, saved: true });
}));

app.delete('/api/jobs/:id/save', auth(), role('seeker'), wrap(async (req, res) => {
  await pool.query('DELETE FROM saved_jobs WHERE user_id=? AND job_id=?', [req.user.id, req.params.id]);
  res.json({ ok: true, saved: false });
}));

// ---------- seeker profile & default resume ----------
// A seeker keeps contact details and one default resume. Applying can reuse it (a copy is made for each application,
// so later changes to the profile never alter an application that was already sent).
const validPhone = (v) => /^\+?[\d\s().-]{7,20}$/.test(v) && v.replace(/\D/g, '').length >= 7 && v.replace(/\D/g, '').length <= 15;

app.get('/api/profile', auth(), role('seeker'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT name, email, phone, location, default_resume_path IS NOT NULL AS has_resume, default_resume_name AS resume_name
     FROM users WHERE id = ?`, [req.user.id]);
  if (!rows[0]) return bad(res, 'Account not found. Please log in again.', 401);
  res.json({ ...rows[0], has_resume: !!rows[0].has_resume });
}));

app.put('/api/profile', auth(), role('seeker'), wrap(async (req, res) => {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const name = str(req.body.name), phone = str(req.body.phone), location = str(req.body.location);
  if (['name', 'phone', 'location'].some((k) => req.body[k] != null && typeof req.body[k] !== 'string')) return bad(res, 'Invalid profile details.');
  if (!name || name.length > 100) return bad(res, 'Enter your name (up to 100 characters).');
  if (phone && !validPhone(phone)) return bad(res, 'Enter a valid phone number with 7 to 15 digits, or leave it blank.');
  if (location.length > 120) return bad(res, 'Location must be 120 characters or fewer.');
  await pool.query('UPDATE users SET name = ?, phone = ?, location = ? WHERE id = ?',
    [name, phone || null, location || null, req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/profile/resume', auth(), role('seeker'), handleResumeUpload, wrap(async (req, res) => {
  if (!req.file) return bad(res, 'A PDF or DOCX resume is required (maximum 5 MB).');
  if (!(await hasValidResumeSignature(req.file))) {
    await removeResumeUpload(req.file);
    return bad(res, 'The uploaded file does not appear to be a valid PDF or DOCX resume.');
  }
  const resumeName = safeOriginalFilename(req.file.originalname);
  let previous;
  try {
    [[previous]] = await pool.query('SELECT default_resume_path FROM users WHERE id = ?', [req.user.id]);
    await pool.query('UPDATE users SET default_resume_path = ?, default_resume_name = ? WHERE id = ?',
      [req.file.filename, resumeName, req.user.id]);
  } catch (error) {
    await removeResumeUpload(req.file);
    throw error;
  }
  await removeStoredResume(previous?.default_resume_path); // the replaced file; applications hold their own copies
  res.json({ ok: true, resume_name: resumeName });
}));

app.delete('/api/profile/resume', auth(), role('seeker'), wrap(async (req, res) => {
  const [[row]] = await pool.query('SELECT default_resume_path FROM users WHERE id = ?', [req.user.id]);
  await pool.query('UPDATE users SET default_resume_path = NULL, default_resume_name = NULL WHERE id = ?', [req.user.id]);
  await removeStoredResume(row?.default_resume_path);
  res.json({ ok: true });
}));

app.get('/api/profile/resume', auth(), role('seeker'), wrap(async (req, res, next) => {
  const [[row]] = await pool.query('SELECT default_resume_path, default_resume_name FROM users WHERE id = ?', [req.user.id]);
  if (!row?.default_resume_path) return bad(res, 'You have not saved a resume yet.', 404);
  const stored = path.basename(row.default_resume_path);
  if (stored !== row.default_resume_path) return bad(res, 'Resume not found.', 404);
  const file = path.join(RESUME_DIR, stored);
  try { await fs.promises.access(file, fs.constants.R_OK); }
  catch (error) {
    if (error.code === 'ENOENT') return bad(res, 'Resume file is no longer available. Please upload it again.', 404);
    throw error;
  }
  res.download(file, safeOriginalFilename(row.default_resume_name || 'resume'), (error) => { if (error) next(error); });
}));

// ---------- applications ----------
app.post('/api/jobs/:id/apply', auth(), role('seeker'), requireVerified, handleResumeUpload, wrap(async (req, res) => {
  // Either a resume is uploaded with the form, or the seeker explicitly chose their saved default resume.
  let defaultResume = null;
  if (!req.file) {
    if (req.body.use_default_resume !== '1') return bad(res, 'A PDF or DOCX resume is required (maximum 5 MB).');
    const [[saved]] = await pool.query('SELECT default_resume_path, default_resume_name FROM users WHERE id = ?', [req.user.id]);
    if (!saved?.default_resume_path) return bad(res, 'You have no saved resume. Upload one here or add it on your profile.');
    defaultResume = saved;
  } else if (!(await hasValidResumeSignature(req.file))) {
    await removeResumeUpload(req.file);
    return bad(res, 'The uploaded file does not appear to be a valid PDF or DOCX resume.');
  }

  const applicantName = typeof req.body.applicant_name === 'string' ? clean(req.body.applicant_name) : '';
  const applicantEmail = typeof req.body.applicant_email === 'string'
    ? clean(req.body.applicant_email).toLowerCase()
    : '';
  const phone = typeof req.body.phone === 'string' ? clean(req.body.phone) : '';
  const location = typeof req.body.location === 'string' ? clean(req.body.location) : '';
  if (req.body.cover_letter != null && typeof req.body.cover_letter !== 'string') {
    await removeResumeUpload(req.file);
    return bad(res, 'Cover letter must be text.');
  }
  const coverLetter = typeof req.body.cover_letter === 'string' ? clean(req.body.cover_letter) : '';
  if (!applicantName || applicantName.length > 100) {
    await removeResumeUpload(req.file);
    return bad(res, 'Enter your name (up to 100 characters).');
  }
  if (!applicantEmail || applicantEmail.length > 150 || !/^\S+@\S+\.\S+$/.test(applicantEmail)) {
    await removeResumeUpload(req.file);
    return bad(res, 'Enter a valid email address (up to 150 characters).');
  }
  const phoneDigits = typeof phone === 'string' ? phone.replace(/\D/g, '').length : 0;
  if (typeof phone !== 'string' || !/^\+?[\d\s().-]{7,20}$/.test(phone) || phoneDigits < 7 || phoneDigits > 15) {
    await removeResumeUpload(req.file);
    return bad(res, 'Enter a valid phone number with 7 to 15 digits.');
  }
  if (!location || location.length > 120) {
    await removeResumeUpload(req.file);
    return bad(res, 'Enter your current location (up to 120 characters).');
  }
  if (coverLetter.length > 5000) {
    await removeResumeUpload(req.file);
    return bad(res, 'Cover letter must be 5,000 characters or fewer.');
  }

  const [jobs] = await pool.query("SELECT id FROM jobs WHERE id=? AND status='open'", [req.params.id]);
  if (!jobs[0]) {
    await removeResumeUpload(req.file);
    return bad(res, 'This job is closed or does not exist.', 404);
  }
  let resumeFilename, resumeName;
  if (req.file) {
    resumeFilename = req.file.filename;
    resumeName = safeOriginalFilename(req.file.originalname);
  } else {
    const source = path.basename(defaultResume.default_resume_path);
    resumeFilename = `${crypto.randomUUID()}${path.extname(source).toLowerCase()}`;
    resumeName = defaultResume.default_resume_name || 'resume';
    try { await fs.promises.copyFile(path.join(RESUME_DIR, source), path.join(RESUME_DIR, resumeFilename), fs.constants.COPYFILE_EXCL); }
    catch (error) {
      if (error.code === 'ENOENT') return bad(res, 'Your saved resume file is no longer available. Please upload it again.');
      throw error;
    }
  }
  const discardResume = () => (req.file ? removeResumeUpload(req.file) : removeStoredResume(resumeFilename));
  try {
    await pool.query(
      `INSERT INTO applications
       (job_id, seeker_id, applicant_name, applicant_email, phone, location, resume_path, resume_original_name, cover_letter)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.params.id,
        req.user.id,
        applicantName,
        applicantEmail,
        phone,
        location,
        resumeFilename,
        resumeName,
        coverLetter || null,
      ],
    );
  } catch (error) {
    await discardResume();
    if (error.code === 'ER_DUP_ENTRY') return bad(res, 'You have already applied to this job.', 409);
    throw error;
  }
  res.status(201).json({ ok: true });
  // After the response: tell the employer who owns the job.
  try {
    const [[info]] = await pool.query(
      `SELECT j.id AS job_id, j.title, e.email AS employer_email, e.name AS employer_name
       FROM jobs j JOIN users e ON e.id = j.employer_id WHERE j.id = ?`, [req.params.id]);
    if (info) notifyNewApplication({ ...info, applicant_name: applicantName });
  } catch (e) { console.error('Could not prepare new-application email:', e.message); }
}));

app.get('/api/applications/mine', auth(), role('seeker'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT a.id, a.status, a.created_at, j.id AS job_id, j.title, j.location, u.company_name
     FROM applications a JOIN jobs j ON j.id=a.job_id JOIN users u ON u.id=j.employer_id
     WHERE a.seeker_id=? ORDER BY a.created_at DESC, a.id DESC`, [req.user.id]);
  res.json(rows);
}));

// A seeker can take back an application while it is still open (applied or shortlisted). Hired and rejected are final.
// The row is deleted (not just flagged), which also removes the person's data and resume, and lets them apply again later.
const WITHDRAWABLE = ['applied', 'shortlisted'];
app.delete('/api/applications/:id', auth(), role('seeker'), wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT status, resume_path FROM applications WHERE id=? AND seeker_id=?', [req.params.id, req.user.id]);
  if (!rows[0]) return bad(res, 'Application not found.', 404);
  if (!WITHDRAWABLE.includes(rows[0].status)) return bad(res, `A ${rows[0].status} application can no longer be withdrawn.`, 409);
  // The status check is repeated in the DELETE so an employer's decision made a moment ago is never overridden.
  const [out] = await pool.query(
    "DELETE FROM applications WHERE id=? AND seeker_id=? AND status IN ('applied','shortlisted')", [req.params.id, req.user.id]);
  if (!out.affectedRows) return bad(res, 'This application was just updated by the employer and can no longer be withdrawn.', 409);
  await removeStoredResume(rows[0].resume_path);
  res.json({ ok: true });
}));

app.get('/api/jobs/:id/applications', auth(), role('employer'), wrap(async (req, res) => {
  const [own] = await pool.query('SELECT id FROM jobs WHERE id=? AND employer_id=?', [req.params.id, req.user.id]);
  if (!own[0]) return bad(res, 'Job not found.', 404);
  // Optional ?status= narrows the list; an unknown value is ignored.
  const wanted = ['applied', 'shortlisted', 'rejected', 'hired'].includes(req.query.status) ? req.query.status : null;
  const [rows] = await pool.query(
    `SELECT a.id, a.status, a.cover_letter, a.created_at,
            COALESCE(a.applicant_name, u.name) AS name,
            COALESCE(a.applicant_email, u.email) AS email,
            a.phone, a.location, a.resume_path IS NOT NULL AS has_resume, a.resume_original_name
     FROM applications a JOIN users u ON u.id=a.seeker_id WHERE a.job_id=? ${wanted ? 'AND a.status=?' : ''}
     ORDER BY a.created_at DESC, a.id DESC`,
    wanted ? [req.params.id, wanted] : [req.params.id]);
  res.json(rows);
}));

app.get('/api/applications/:id/resume', auth(), role('employer'), wrap(async (req, res, next) => {
  const [rows] = await pool.query(
    `SELECT a.resume_path, a.resume_original_name
     FROM applications a JOIN jobs j ON j.id = a.job_id
     WHERE a.id = ? AND j.employer_id = ?`,
    [req.params.id, req.user.id],
  );
  if (!rows.length || !rows[0].resume_path) return bad(res, 'Resume not found.', 404);

  const storedFilename = path.basename(rows[0].resume_path);
  if (storedFilename !== rows[0].resume_path) return bad(res, 'Resume not found.', 404);
  const resumePath = path.join(RESUME_DIR, storedFilename);
  try {
    await fs.promises.access(resumePath, fs.constants.R_OK);
  } catch (error) {
    if (error.code === 'ENOENT') return bad(res, 'Resume file is no longer available.', 404);
    throw error;
  }
  res.download(resumePath, safeOriginalFilename(rows[0].resume_original_name || 'resume'), (error) => {
    if (error) next(error);
  });
}));

app.patch('/api/applications/:id/status', auth(), role('employer'), wrap(async (req, res) => {
  if (!['applied', 'shortlisted', 'rejected', 'hired'].includes(req.body.status)) return bad(res, 'Invalid status.');
  const [[before]] = await pool.query(
    `SELECT a.status, COALESCE(a.applicant_email, u.email) AS applicant_email, COALESCE(a.applicant_name, u.name) AS applicant_name,
            j.title, j.company_name
     FROM applications a JOIN jobs j ON j.id = a.job_id JOIN users u ON u.id = a.seeker_id
     WHERE a.id = ? AND j.employer_id = ?`, [req.params.id, req.user.id]);
  if (!before) return bad(res, 'Application not found.', 404);
  const [out] = await pool.query(
    `UPDATE applications a JOIN jobs j ON j.id=a.job_id SET a.status=? WHERE a.id=? AND j.employer_id=?`,
    [req.body.status, req.params.id, req.user.id]);
  if (!out.affectedRows) return bad(res, 'Application not found.', 404);
  res.json({ ok: true });
  // Only a real change emails the applicant (picking the same status again, or a withdrawn application, sends nothing).
  if (before.status !== req.body.status) notifyStatusChange(before, req.body.status);
}));

// ---------- errors ----------
app.use('/api', (req, res) => bad(res, 'Not found.', 404));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  pool.query('SELECT 1')
    .then(() => app.listen(PORT, () => console.log(`Job Portal running at http://localhost:${PORT}`)))
    .catch((e) => { console.error('Cannot connect to MySQL:', e.message, '\nCheck your .env and run: npm run db:init'); process.exit(1); });
}
module.exports = app;

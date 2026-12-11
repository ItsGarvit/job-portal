// Creates the database and tables (no demo data). Run with: npm run db:init
// Safe to re-run: it also upgrades databases created by older versions of this project.
// To add demo accounts/jobs for local development, run: npm run db:seed
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config, dbName } = require('./pool');

async function columnsOf(conn, table) {
  const [columns] = await conn.query(`SHOW COLUMNS FROM \`${table}\``);
  return new Map(columns.map((column) => [column.Field, column]));
}

async function ensureApplicationDetailsColumns(conn) {
  const existing = await columnsOf(conn, 'applications');
  const additions = [
    ['applicant_name', 'VARCHAR(100) NULL'],
    ['applicant_email', 'VARCHAR(150) NULL'],
    ['phone', 'VARCHAR(30) NULL'],
    ['location', 'VARCHAR(120) NULL'],
    ['resume_path', 'VARCHAR(255) NULL'],
    ['resume_original_name', 'VARCHAR(255) NULL'],
  ];

  for (const [name, definition] of additions) {
    if (!existing.has(name)) {
      await conn.query(`ALTER TABLE applications ADD COLUMN ${name} ${definition}`);
    }
  }
}

// "remote" used to be a job type. It is now a separate work_mode, so a remote job can also be
// full-time, part-time, contract or an internship.
async function ensureWorkModeColumn(conn) {
  const jobColumns = await columnsOf(conn, 'jobs');
  if (!jobColumns.has('work_mode')) {
    await conn.query(
      "ALTER TABLE jobs ADD COLUMN work_mode ENUM('onsite','hybrid','remote') NOT NULL DEFAULT 'onsite' AFTER job_type");
  }
  const jobType = (await columnsOf(conn, 'jobs')).get('job_type');
  if (/'remote'/.test(jobType.Type)) {
    await conn.query("UPDATE jobs SET work_mode = 'remote', job_type = 'full-time' WHERE job_type = 'remote'");
    await conn.query(
      "ALTER TABLE jobs MODIFY job_type ENUM('full-time','part-time','contract','internship') NOT NULL DEFAULT 'full-time'");
  }
}

// Full-text search: a FULLTEXT index can only cover one table, so the employer's company name is copied
// onto each job (jobs.company_name). Older databases get the column, a backfill and the index here.
async function ensureJobSearchIndex(conn) {
  if (!(await columnsOf(conn, 'jobs')).has('company_name')) {
    await conn.query('ALTER TABLE jobs ADD COLUMN company_name VARCHAR(150) NULL AFTER salary_max');
  }
  await conn.query(
    'UPDATE jobs j JOIN users u ON u.id = j.employer_id SET j.company_name = u.company_name WHERE j.company_name IS NULL AND u.company_name IS NOT NULL');
  const [indexes] = await conn.query("SHOW INDEX FROM jobs WHERE Key_name = 'ft_jobs_search'");
  if (indexes.length === 0) {
    await conn.query('ALTER TABLE jobs ADD FULLTEXT KEY ft_jobs_search (title, description, company_name)');
  }
}

// Accounts that existed before email verification was added are treated as verified, so nobody is locked out.
async function ensureEmailVerifiedColumn(conn) {
  if (!(await columnsOf(conn, 'users')).has('email_verified')) {
    await conn.query('ALTER TABLE users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER company_name');
    await conn.query('UPDATE users SET email_verified = 1');
  }
}

// Seeker profile: contact details and one default resume that can be reused when applying.
async function ensureProfileColumns(conn) {
  const existing = await columnsOf(conn, 'users');
  const additions = [
    ['phone', 'VARCHAR(30) NULL'],
    ['location', 'VARCHAR(120) NULL'],
    ['default_resume_path', 'VARCHAR(255) NULL'],
    ['default_resume_name', 'VARCHAR(255) NULL'],
  ];
  for (const [name, definition] of additions) {
    if (!existing.has(name)) await conn.query(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
  }
}

(async () => {
  const conn = await mysql.createConnection({ ...config, multipleStatements: true });
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4`);
  await conn.query(`USE \`${dbName}\``);
  await conn.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  await ensureApplicationDetailsColumns(conn);
  await ensureWorkModeColumn(conn);
  await ensureJobSearchIndex(conn);
  await ensureEmailVerifiedColumn(conn);
  await ensureProfileColumns(conn);
  console.log(`Database "${dbName}" is ready.`);
  await conn.end();
})().catch((e) => { console.error('DB init failed:', e.message); process.exit(1); });

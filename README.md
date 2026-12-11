# Job Portal (Node.js + Express + MySQL)

Employers post jobs and review applicants. Job seekers search jobs and apply.

## Screenshots
Add your own captures to [docs/screenshots](docs/screenshots) with these names and they will show up here. Run `npm run db:seed` first so the pages have data (log in with any demo account, password `dummy123`).

| | |
| --- | --- |
| ![Job search](docs/screenshots/search.png)<br>*Job search with filters (`search.png`)* | ![Job details](docs/screenshots/job-detail.png)<br>*Job details and Apply (`job-detail.png`)* |
| ![Apply form](docs/screenshots/apply.png)<br>*Applying with a saved resume (`apply.png`)* | ![Employer dashboard](docs/screenshots/dashboard.png)<br>*Employer dashboard with applicant counts (`dashboard.png`)* |
| ![Applicants](docs/screenshots/applicants.png)<br>*Applicants page with status filter (`applicants.png`)* | ![Profile](docs/screenshots/profile.png)<br>*Seeker profile and default resume (`profile.png`)* |
 
## Setup
1. Install Node.js 18+ and MySQL 8 (MariaDB also works).
2. `npm install`
3. Copy `.env.example` to `.env` and fill it in:
   - `DB_PASSWORD`: your MySQL password.
   - `JWT_SECRET`: **required**, at least 32 random characters. The server refuses to start without it. Generate one with
     `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. `npm run db:init` creates the `job_portal` database and tables (no demo data).
5. *(Optional, development only)* `npm run db:seed` adds demo accounts, jobs and applications.
6. `npm start`, then open http://localhost:3000
   - While developing, use `npm run dev` instead: it restarts the server automatically when you change `server.js`, `lib/`, `db/` or `.env` (front-end files in `public/` are served fresh, so they need no restart).

`.env` is git-ignored. Never commit it.

### Config validation
The server checks `.env` on startup (`lib/env.js`) and refuses to start, with a plain list of what is wrong, if something is invalid: a missing or weak `JWT_SECRET`, a non-numeric `PORT` / `DB_PORT` / `SMTP_PORT` / `TRUST_PROXY`, or an `APP_URL` that is not an http(s) address. With `NODE_ENV=production` it also requires a real (non-localhost) `APP_URL`, and prints warnings (never fatal) for a missing `SMTP_HOST`, `TRUST_PROXY`, `DB_PASSWORD` or a non-HTTPS `APP_URL`. Run `npm run check-env` to check your `.env` without starting the server.

### Demo data (development only)
`npm run db:seed` creates 5 employer accounts and 10 job seeker accounts, all with the password `dummy123`, plus 20 job listings spread across the employers and sample applications. Edit names, companies, jobs and applications in [db/seed.js](db/seed.js).

- `npm run db:seed` only adds what is missing. It never changes existing accounts or jobs.
- `npm run db:seed -- --refresh` resets the demo accounts' passwords and the demo jobs' details back to the values in `seed.js`.
- Seeding refuses to run when `NODE_ENV=production`, because the demo password is public.

### Upgrading an existing database
Run `npm run db:init` again after pulling updates. It is safe to re-run and upgrades older databases:
- adds the application-detail columns (name, email, phone, location, resume) if missing;
- adds the `saved_jobs` table (from `schema.sql`);
- adds the seeker profile columns on `users` (phone, location, default resume);
- adds `users.email_verified` (existing accounts are marked verified) and the `auth_tokens` table;
- adds `jobs.company_name` (copied from the employer, so it can be full-text indexed), backfills it and creates the FULLTEXT index `ft_jobs_search`;
- moves "remote" out of job types into the new **work mode** field. Existing remote jobs become *full-time + remote*; edit them if they should be another type.

## Features
- Sign up / log in as **Job seeker** or **Employer** (bcrypt passwords, JWT sessions). After logging in you return to the page you were trying to reach.
- **Email verification:** new accounts get a link by email (valid 24 hours). Until it is confirmed, a banner is shown and the account can browse but not apply for jobs or post listings. Existing accounts are treated as verified.
- **Password reset:** "Forgot your password?" on the log in page emails a one-time link (valid 1 hour). The reply is identical whether or not the email has an account. Following the link also verifies the email.
- Search jobs by keyword, city, job type (full-time, part-time, contract, internship) and work mode (on-site, hybrid, remote)
- Keyword search uses a MySQL **FULLTEXT** index (title, description, company) with word-prefix matching ("develop" finds "developer") and best matches first. Very short words (e.g. "QA"), symbols and non-English text fall back to a plain substring search
- **Salary, date and sort filters:** a *minimum salary* (₹/year) keeps jobs whose pay can reach that amount (the top of the listed range, or the single figure given); jobs with no salary listed are left out while it is set. *Posted within* limits results to the last 24 hours, 3, 7, 14 or 30 days. *Sort* offers best match (keyword searches), newest, oldest, salary high to low and salary low to high; jobs with no salary always come last in the salary sorts. All of them combine with the other filters and are kept while paging
- Paginated results (10 per page) with a result count and Previous / Next controls; filters are kept while paging
- Employers: post, edit, close/reopen, delete jobs; view applicants and set status (applied, shortlisted, rejected, hired)
- Seekers: apply once per job with a cover letter, track application status, and **withdraw** an application while it is still *applied* or *shortlisted* (hired and rejected are final). Withdrawing deletes the application and its resume file, and the seeker may apply again later
- Job applications require name, email, phone, current location, and a PDF/DOCX resume (max 5 MB); cover letters are optional
- **Saved jobs:** seekers can bookmark a job with *Save job* on its page and review or remove them under **Saved jobs**. Closed jobs stay in the list, marked closed. Saving the same job twice is harmless
- **Profile & default resume:** seekers keep a name, phone, location and one default resume (PDF/DOCX) under **Profile**. When applying, the phone and location are pre-filled and a "Use my saved resume" box skips the upload. Each application gets its own copy of the file, so replacing or removing the default never changes an application already sent, and withdrawing never deletes the default. Email can't be changed from the profile page
- **Email notifications:** the employer gets an email when someone applies to their job (applicant name and a link to the applicants page), and the applicant gets an email when their status changes to *shortlisted*, *hired* or *rejected*. Emails go to the address given on the application, are sent after the response so a mail problem never blocks an action, and are skipped when the status doesn't actually change or goes back to *applied*. Set `NOTIFY_EMAILS=off` to disable them
- **Applicant counts and status filter:** each job on the employer dashboard shows its total applicants plus a breakdown by status (e.g. "3 applied · 1 shortlisted"). The applicants page has *All / Applied / Shortlisted / Rejected / Hired* filter buttons with live counts; changing an applicant's status updates the counts immediately
- Uploaded resumes are stored locally and can only be downloaded by the employer who owns the job. They are deleted from disk when the job is deleted.

## Tests
`npm test` runs the suite with Node's built-in test runner plus [supertest](https://github.com/ladjs/supertest) (installed by `npm install`).
- `tests/env.test.js`: the `.env` validation rules.
- `tests/api.test.js`: the HTTP API (register/login, role and verification checks, job posting and search filters, applying with resume checks, status-change emails, withdrawing, saved jobs).
- **No MySQL is needed.** `tests/helpers.js` swaps the database pool for an in-memory fake, and each test lists the rows it expects the database to return. Emails go to an in-memory outbox instead of SMTP. If a route runs a query a test didn't expect, the test fails with that SQL in the message, so changing a query in `server.js` usually means updating the matching `db.on(/.../, ...)` line.
- The tests do not cover the SQL itself (FULLTEXT behaviour, joins, constraints); try those against a real database with `npm run db:seed`.

## Email setup
Set `APP_URL` and the `SMTP_*` values in `.env` (see `.env.example`). The same setup sends the application and status-change notifications. Any SMTP provider works (Gmail app password, Brevo, SendGrid, Mailgun, SES...). With no `SMTP_HOST` in development, emails are printed in the terminal running `npm start`, so you can copy the link from there. Links and tokens: only a SHA-256 hash of each token is stored, tokens are single-use, and a newer link replaces an older one.

## Security
- All queries use parameterised SQL; search wildcards (`%`, `_`) are escaped; all user text is escaped in the UI
- Passwords: 8 to 72 bytes with at least one letter and one number, hashed with bcrypt
- Login is rate-limited (10 failed attempts per 15 minutes per IP) and registration to 10 per hour per IP
- Security headers via `helmet` (including a Content-Security-Policy)
- Resume uploads are checked for extension, MIME type, size and file signature (PDF / DOCX)
- The JWT secret has no fallback value; a missing or weak one stops the server from starting

### Before deploying publicly
See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the full guide (HTTPS and `trust proxy`, nginx/Caddy examples, process manager, moving resumes to S3, backups, launch checklist). The short version:

- Serve over HTTPS. If you run behind a reverse proxy or load balancer, set `TRUST_PROXY=1` (number of proxies) so rate limiting sees real visitor IPs.
- Set `NODE_ENV=production` and do **not** run `db:seed`.
- Local-disk resume storage and the absence of virus scanning are fine for a demo, but for real use consider object storage (e.g. S3) and scanning uploads.
- Resetting a password does not sign out sessions that are already open (login tokens last 7 days). Add a token-version check if you need that.
- The login token is kept in `localStorage`. That is acceptable because all output is escaped, but never render user content as raw HTML.

## Database tables
`users` → `jobs` (employer_id) → `applications` (job_id, seeker_id; unique per pair)
`saved_jobs` (user_id, job_id; one row per pair)

## API
POST /api/auth/register, /api/auth/login, GET /api/auth/me
POST /api/auth/verify-email, /api/auth/resend-verification, /api/auth/forgot-password, /api/auth/reset-password
GET /api/jobs?q=&location=&type=&work_mode=&min_salary=&posted_within=&sort=&page=&limit= → `{ jobs, page, limit, total, totalPages }` (`min_salary` whole rupees per year; `posted_within` 1 to 365 days; `sort` is `relevance`, `newest`, `oldest`, `salary_high` or `salary_low`; bad numbers return 400, an unknown `sort` is ignored) (`limit` defaults to 10, max 50; a page past the end returns the last page)
GET /api/jobs/:id, GET /api/jobs/mine
POST /api/jobs, PUT /api/jobs/:id, PATCH /api/jobs/:id/status, DELETE /api/jobs/:id
POST /api/jobs/:id/apply (multipart form with the resume, or `use_default_resume=1` to reuse the profile resume), GET /api/applications/mine
GET /api/jobs/:id/applications?status= (optional status filter), GET /api/jobs/mine also returns `applicant_count` and `applied_count`, `shortlisted_count`, `rejected_count`, `hired_count`, PATCH /api/applications/:id/status
GET /api/applications/:id/resume (employer who owns the job only)
GET/PUT /api/profile, POST/GET/DELETE /api/profile/resume (seekers only; the default resume)
GET /api/saved-jobs, PUT /api/jobs/:id/save, DELETE /api/jobs/:id/save (seekers only; `GET /api/jobs/:id` also returns `already_saved` for a seeker)
DELETE /api/applications/:id (seeker withdraws their own application; 409 once hired or rejected)

# Deployment notes

A checklist for putting the Job Portal on a public server. Nothing here is required for local development.

## 1. Environment

Set these on the server (a `.env` file next to `server.js`, or your host's environment settings):

```
NODE_ENV=production
PORT=3000
JWT_SECRET=<48+ random characters>
DB_HOST=... DB_PORT=3306 DB_USER=... DB_PASSWORD=... DB_NAME=job_portal
APP_URL=https://jobs.example.com
TRUST_PROXY=1
SMTP_HOST=... SMTP_PORT=587 SMTP_USER=... SMTP_PASS=... MAIL_FROM="Job Portal <no-reply@example.com>"
```

Run `npm run check-env` on the server. In production it fails on a missing or localhost `APP_URL` and warns about missing SMTP, `TRUST_PROXY` or `DB_PASSWORD`.

Then `npm ci --omit=dev`, `npm run db:init` and `npm start`. **Never run `npm run db:seed` in production** (it refuses when `NODE_ENV=production`, because the demo password is public).

## 2. HTTPS and `trust proxy`

Terminate HTTPS at a reverse proxy (nginx, Caddy, a cloud load balancer) and forward to the Node app over plain HTTP on localhost.

- Set `TRUST_PROXY=1` (the number of proxies in front of the app). Without it, rate limiting sees the proxy's IP for every visitor, so one person's failed logins can lock everyone out. Too high a number is also wrong: clients could fake their IP with an `X-Forwarded-For` header.
- Helmet already sends the HSTS header, so once the site is served over HTTPS, browsers will insist on it.
- `APP_URL` must be the public `https://` address; it is used for the links in verification and reset emails.

Example nginx server block:

```nginx
server {
  listen 443 ssl http2;
  server_name jobs.example.com;
  # ssl_certificate / ssl_certificate_key (e.g. from certbot)

  client_max_body_size 6m;          # resumes are limited to 5 MB

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
server { listen 80; server_name jobs.example.com; return 301 https://$host$request_uri; }
```

Caddy does the same in three lines: `jobs.example.com { reverse_proxy 127.0.0.1:3000 }` (it gets certificates automatically).

## 3. Keep the process running

Use a process manager so the app restarts after a crash or reboot, for example `pm2 start server.js --name job-portal && pm2 save && pm2 startup`, or a systemd service, or a container with a restart policy.

## 4. Resume storage

Resumes are saved in `uploads/resumes/` on the server's disk. That is fine for one server, as long as:

- the folder is on a **persistent disk or volume** (containers and many PaaS hosts wipe local files on every deploy),
- it is included in backups, and the database and the folder are restored together (the database stores only each file's name),
- the folder is not served publicly (it isn't: files are only sent through the employer-only download route).

If you run more than one server, or your host has no persistent disk, move resumes to object storage such as **Amazon S3** (or any S3-compatible service). The code that touches the files is small and lives in `server.js`:

| What it does today | Where | With S3 |
| --- | --- | --- |
| multer `diskStorage` saves the upload | `resumeUpload` | `multer.memoryStorage()` (5 MB limit), then `PutObject` the buffer under a random key such as `resumes/<uuid>.pdf` |
| checks the file signature | `hasValidResumeSignature` | check the first bytes of `req.file.buffer` instead of reading a path |
| deletes a file | `removeResumeUpload`, `removeStoredResume` | `DeleteObject` |
| copies the default resume for an application | `fs.copyFile` in the apply route | `CopyObject` |
| employer / seeker download | `res.download(...)` in two routes | stream `GetObject` to the response with `Content-Disposition`, or redirect to a short-lived presigned URL |

Keep the bucket **private** (block all public access) and give the app's IAM user only `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on that bucket's `resumes/` prefix. Existing local files can be uploaded once with a script that uses the same names already stored in `applications.resume_path` and `users.default_resume_path`, so no database change is needed. Consider virus-scanning uploads (for example ClamAV, or S3 malware protection) before employers download them.

## 5. Database

- Use a dedicated MySQL user with rights only on the `job_portal` database, not `root`.
- Turn on automated backups; keep the database and resume storage backups in step.
- `db:init` is safe to re-run after updates and upgrades older schemas.

## 6. Known limits to decide about

- Resetting a password does not sign out sessions that are already open (tokens last 7 days).
- The login token lives in `localStorage`; that is acceptable here because all output is escaped, but never render user content as raw HTML.
- Rate-limit counters are kept in memory, so they reset on restart and are per-process. With several app instances, use a shared store (for example Redis) for `express-rate-limit`.
- Logs go to the console; ship them somewhere durable (your host's log service, or pm2/systemd logs with rotation).

## Pre-launch checklist

- [ ] `NODE_ENV=production`, strong `JWT_SECRET`, `npm run check-env` passes with no warnings you care about
- [ ] HTTPS works, HTTP redirects to it, `TRUST_PROXY` matches your proxy count
- [ ] A test registration email and a password-reset email actually arrive
- [ ] Resumes survive a redeploy (persistent disk or S3)
- [ ] Database and resumes are backed up
- [ ] `db:seed` was never run on this database

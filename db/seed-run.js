// Adds demo accounts, jobs and applications for local development.
//   npm run db:seed              add anything missing (never touches existing rows)
//   npm run db:seed -- --refresh reset demo account passwords and demo job details to seed.js values
// Refuses to run when NODE_ENV=production, because the demo accounts share a publicly known password.
const mysql = require('mysql2/promise');
const { config, dbName } = require('./pool');
const { seedDemoUsers, seedDemoJobs, seedDemoApplications } = require('./seed');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo data: NODE_ENV is "production".');
  process.exit(1);
}

const refresh = process.argv.includes('--refresh');

(async () => {
  const conn = await mysql.createConnection({ ...config, database: dbName });
  await seedDemoUsers(conn, { refresh });
  const jobIds = await seedDemoJobs(conn, { refresh });
  await seedDemoApplications(conn, jobIds);
  console.log(`Demo data is ready in "${dbName}"${refresh ? ' (refreshed)' : ''}.`);
  await conn.end();
})().catch((e) => {
  console.error('Seeding failed:', e.message, '\nHave you run: npm run db:init ?');
  process.exit(1);
});

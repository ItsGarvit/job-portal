// Run with: npm run check-env  (checks .env without starting the server)
require('dotenv').config();
const { validateEnv } = require('../lib/env');
const { errors, warnings } = validateEnv();
warnings.forEach((w) => console.warn(`warning: ${w}`));
errors.forEach((e) => console.error(`error:   ${e}`));
if (errors.length) process.exit(1);
console.log(`.env looks good${warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? 's' : ''})` : ''}.`);

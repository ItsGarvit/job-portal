// Checks the environment variables (.env) when the server starts, so a typo or a missing value fails fast with a
// clear message instead of causing a confusing error later. validateEnv() is a pure function (easy to test);
// checkEnv() prints the result and stops the process when something is wrong.
const PLACEHOLDER_SECRETS = ['change_this_to_a_long_random_string', 'dev-secret-change-me'];
const NOTIFY_VALUES = /^(on|true|1|yes|off|false|0|no)$/i;

const isPort = (v) => /^\d{1,5}$/.test(v) && Number(v) >= 1 && Number(v) <= 65535;
const isHttpUrl = (v) => {
  try { return ['http:', 'https:'].includes(new URL(v).protocol); } catch { return false; }
};

function validateEnv(env = process.env) {
  const errors = [], warnings = [];
  const get = (k) => (typeof env[k] === 'string' ? env[k].trim() : '');
  const production = get('NODE_ENV') === 'production';

  // Required
  const secret = env.JWT_SECRET || '';
  if (!secret) errors.push('JWT_SECRET is not set. Use a random string of at least 32 characters (see .env.example).');
  else if (secret.length < 32 || PLACEHOLDER_SECRETS.includes(secret)) errors.push('JWT_SECRET is too weak or still the example value. Use a random string of at least 32 characters.');

  // Numbers
  if (get('PORT') && !isPort(get('PORT'))) errors.push(`PORT must be a number from 1 to 65535 (got "${get('PORT')}").`);
  if (get('DB_PORT') && !isPort(get('DB_PORT'))) errors.push(`DB_PORT must be a number from 1 to 65535 (got "${get('DB_PORT')}").`);
  if (get('SMTP_PORT') && !isPort(get('SMTP_PORT'))) errors.push(`SMTP_PORT must be a number from 1 to 65535 (got "${get('SMTP_PORT')}").`);
  if (get('TRUST_PROXY') && !/^\d+$/.test(get('TRUST_PROXY'))) errors.push(`TRUST_PROXY must be a whole number of proxies in front of the app, e.g. 1 (got "${get('TRUST_PROXY')}").`);

  // Values that must look right
  if (get('APP_URL') && !isHttpUrl(get('APP_URL'))) errors.push(`APP_URL must be a full web address starting with http:// or https:// (got "${get('APP_URL')}").`);
  if (get('NOTIFY_EMAILS') && !NOTIFY_VALUES.test(get('NOTIFY_EMAILS'))) warnings.push(`NOTIFY_EMAILS "${get('NOTIFY_EMAILS')}" is not recognised; notifications stay ON. Use "off" to disable them.`);
  if (get('SMTP_USER') && !get('SMTP_PASS')) warnings.push('SMTP_USER is set but SMTP_PASS is empty; sending mail will probably fail.');
  if (get('SMTP_HOST') && !get('MAIL_FROM') && !get('SMTP_USER')) warnings.push('SMTP_HOST is set but neither MAIL_FROM nor SMTP_USER is; emails have no sender address.');

  // Production-only advice
  if (production) {
    if (!get('APP_URL')) errors.push('APP_URL must be set in production, otherwise the links in emails point to localhost.');
    else if (/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(get('APP_URL'))) errors.push('APP_URL points to localhost in production. Set it to your public address.');
    else if (!/^https:/i.test(get('APP_URL'))) warnings.push('APP_URL is not https://. Serve the site over HTTPS in production.');
    if (!get('SMTP_HOST')) warnings.push('SMTP_HOST is not set, so nobody can verify their email or reset a password.');
    if (!get('TRUST_PROXY')) warnings.push('TRUST_PROXY is not set. If the app is behind a proxy or load balancer, rate limiting will see the proxy\'s IP for everyone.');
    if (!get('DB_PASSWORD')) warnings.push('DB_PASSWORD is empty. Use a database password in production.');
  }
  if (get('DB_PASSWORD') === 'your_mysql_password') warnings.push('DB_PASSWORD is still the example value from .env.example.');

  return { errors, warnings };
}

// Prints problems and exits with code 1 when there are errors. Warnings never stop the server.
function checkEnv(env = process.env, { exit = process.exit, log = console } = {}) {
  const { errors, warnings } = validateEnv(env);
  if (env.NODE_ENV !== 'test') warnings.forEach((w) => log.warn(`Config warning: ${w}`));
  if (errors.length) {
    log.error(`\nThe server cannot start because of problems in your .env:\n${errors.map((e) => `  - ${e}`).join('\n')}\n\nSee .env.example for the expected values.`);
    exit(1);
  }
  return { errors, warnings };
}

module.exports = { validateEnv, checkEnv };

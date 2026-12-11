// Sends email through SMTP (nodemailer). Configure SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_FROM in .env.
// Without SMTP_HOST, development prints each email (including its links) to the console so you can test flows
// without a mail server; production just logs that nothing was sent, so secret links never land in logs.
const nodemailer = require('nodemailer');

const outbox = []; // only filled when NODE_ENV=test, so tests can read the emails the app "sent"
let transport = null;

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

async function sendMail({ to, subject, text }) {
  if (process.env.NODE_ENV === 'test') { outbox.push({ to, subject, text }); return; }
  if (!process.env.SMTP_HOST) {
    if (process.env.NODE_ENV === 'production') console.warn(`SMTP_HOST is not set, so "${subject}" was not sent to ${to}.`);
    else console.log(`\n--- Email (SMTP not configured, printed instead) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`);
    return;
  }
  await getTransport().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
}

module.exports = { sendMail, outbox };

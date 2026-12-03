const fs = require('fs');
const nodemailer = require('nodemailer');
const { DateTime } = require('luxon');

// Load configuration
const config = JSON.parse(fs.readFileSync('./config/mail-config.json', 'utf8'));
const isAgentMailConfigured = config.agentMail && config.agentMail.enabled;

// Create a unique dedupe key
const runId = process.env.RUN_ID || 'unknown';
const now = DateTime.utc().toISO();
const dedupeKey = `${now}-${runId}`;

// Email content
const mailOptions = {
  from: isAgentMailConfigured ? config.agentMail.from : config.fallbackMail.from,
  to: 'qwe2181@126.com',
  cc: 'ltzyz2181@gmail.com',
  subject: 'Daily Snapshot - No Changes',
  text: 'This is a short snapshot email. No new items to report.'
};

// Transporter setup
let transporter;
if (isAgentMailConfigured) {
  transporter = nodemailer.createTransport(config.agentMail.transport);
} else {
  mailOptions.subject += ' [Fallback]';
  transporter = nodemailer.createTransport(config.fallbackMail.transport);
}

// Send the email
transporter.sendMail(mailOptions, (error, info) => {
  if (error) {
    console.error('Error sending email:', error);
    writeReceipt(dedupeKey, 'failed', null, null, error.message);
  } else {
    console.log('Email sent:', info.messageId);
    writeReceipt(dedupeKey, 'sent', info.messageId, info.envelope, null);
  }
});

function writeReceipt(dedupeKey, status, messageId, envelope, error) {
  const receipt = {
    dedupe_key: dedupeKey,
    channel: isAgentMailConfigured ? 'agent_mail' : 'fallback',
    recipients: mailOptions.to,
    cc: mailOptions.cc,
    utc_timestamp: now,
    send_status: status,
    message_id: messageId,
    thread_id: envelope ? envelope.messageId : null,
    sent_inbox_readback_evidence: null,
    error: error
  };
  fs.writeFileSync(`./receipts/${dedupeKey}.json`, JSON.stringify(receipt, null, 2));
}
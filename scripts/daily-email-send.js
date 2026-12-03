// Deprecated 2026-12-03: the original stub used a timestamp dedupe key (effectively no
// dedupe), required an absent config/mail-config.json and an uninstalled SMTP library,
// never created ./receipts/, and had no Sent/INBOX readback.
//
// The production implementation is scripts/daily-email-send.mjs, wired into
// .github/workflows/deep-superagent-daily.yml on the natural cron. It keeps its SMTP
// transport in scripts/send-mail.py so the single-egress gate stays the only sender.
// This file is intentionally inert; nothing requires it.

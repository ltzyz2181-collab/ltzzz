#!/usr/bin/env python3
"""Read-only IMAP Message-ID readback for the daily report.

Checks the configured recipient mailboxes (Gmail and/or QQ shared inbox) for the exact
Message-ID that SMTP accepted. It never marks messages as read, never fetches bodies and
never prints credentials. A missing credential, transport error or empty result is a
failed readback, never a delivery confirmation.

Output (stdout, JSON):
  {schema, message_id, found, reason, attempts, matches[], searches[]}
Exit 0 only when found, else 1.
"""
import argparse
import email
import imaplib
import json
import os
import ssl
import sys
import time

SCHEMA = 'ltzzz.imap-readback.v1'


def _normalize_message_id(value):
    return str(value or '').strip().strip('<>').strip().lower()


def _safe_message_id(value):
    # IMAP search strings cannot contain CR/LF; quotes would break the argument.
    return str(value or '').replace('\r', '').replace('\n', '').replace('"', '').strip()


def _decode(value):
    try:
        return str(value or '').strip()
    except Exception:  # noqa: BLE001
        return ''


def accounts(env):
    items = []
    if env.get('GMAIL_IMAP_USER') and env.get('GMAIL_IMAP_APP_PASSWORD'):
        items.append({
            'account': 'gmail',
            'host': env.get('GMAIL_IMAP_HOST', 'imap.gmail.com'),
            'port': int(env.get('GMAIL_IMAP_PORT', '993')),
            'user': env['GMAIL_IMAP_USER'],
            'password': env['GMAIL_IMAP_APP_PASSWORD'],
        })
    if env.get('QQ_IMAP_USER') and env.get('QQ_IMAP_PASSWORD'):
        items.append({
            'account': 'qq_shared',
            'host': env.get('QQ_IMAP_HOST', 'imap.qq.com'),
            'port': int(env.get('QQ_IMAP_PORT', '993')),
            'user': env['QQ_IMAP_USER'],
            'password': env['QQ_IMAP_PASSWORD'],
        })
    if not items and env.get('MAIL_ADDRESS') and env.get('MAIL_PASSWORD'):
        items.append({
            'account': 'mail_default',
            'host': env.get('MAIL_IMAP_HOST', 'imap.gmail.com'),
            'port': int(env.get('MAIL_IMAP_PORT', '993')),
            'user': env['MAIL_ADDRESS'],
            'password': env['MAIL_PASSWORD'],
        })
    return items


def _fetch_message_ids(box, uids):
    found = []
    for uid in uids:
        try:
            typ, parts = box.fetch(uid, '(BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])')
        except Exception:  # noqa: BLE001 - one bad message must not abort the scan
            continue
        if typ != 'OK':
            continue
        raw = b''
        for part in parts or []:
            if isinstance(part, tuple):
                raw = part[1]
        message = email.message_from_bytes(raw)
        found.append(_decode(message.get('Message-ID')))
    return found


def search_account(cfg, message_id, folder, days):
    target = _normalize_message_id(message_id)
    entry = {'account': cfg['account'], 'folder': folder, 'status': 'not_found', 'matches': 0}
    box = None
    try:
        box = imaplib.IMAP4_SSL(cfg['host'], cfg['port'], ssl_context=ssl.create_default_context(), timeout=25)
        box.login(cfg['user'], cfg['password'])
        typ, _ = box.select(folder, readonly=True)
        if typ != 'OK':
            entry['status'] = 'blocked_imap_select'
            return entry
        ids = []
        try:
            typ, data = box.search(None, 'HEADER', 'Message-ID', '"%s"' % _safe_message_id(message_id))
            if typ == 'OK' and data and data[0]:
                ids = data[0].split()
        except Exception:  # noqa: BLE001 - fall back to a bounded header scan
            ids = []
        if not ids:
            since = time.strftime('%d-%b-%Y', time.gmtime(time.time() - days * 86400))
            typ, data = box.search(None, '(SINCE %s)' % since)
            if typ == 'OK' and data and data[0]:
                ids = data[0].split()[-200:]
        for header_id in _fetch_message_ids(box, ids):
            if _normalize_message_id(header_id) == target:
                entry['status'] = 'found'
                entry['matches'] += 1
                entry['matched_message_id'] = header_id[:200]
                return entry
        return entry
    except imaplib.IMAP4.error as exc:
        entry['status'] = 'blocked_imap_auth_or_protocol'
        entry['detail'] = str(exc)[:120]
        return entry
    except Exception as exc:  # noqa: BLE001 - network faults are expected
        entry['status'] = 'blocked_imap_transport'
        entry['detail'] = type(exc).__name__
        return entry
    finally:
        if box is not None:
            try:
                box.logout()
            except Exception:  # noqa: BLE001
                pass


def readback(message_id, attempts=1, delay=5, folders=None, env=None, sleep=time.sleep):
    env = dict(os.environ if env is None else env)
    folders = folders or ['INBOX']
    configs = accounts(env)
    if not configs:
        return {
            'schema': SCHEMA,
            'message_id': message_id,
            'found': False,
            'reason': 'blocked_missing_credentials',
            'attempts': 0,
            'matches': [],
            'searches': [],
        }
    all_searches = []
    for attempt in range(1, max(1, attempts) + 1):
        all_searches = []
        matches = []
        for cfg in configs:
            for folder in folders:
                entry = search_account(cfg, message_id, folder, days=2)
                all_searches.append(entry)
                if entry['status'] == 'found':
                    matches.append({
                        'account': entry['account'],
                        'folder': entry['folder'],
                        'message_id': entry.get('matched_message_id', message_id),
                    })
        if matches:
            return {
                'schema': SCHEMA,
                'message_id': message_id,
                'found': True,
                'reason': 'message_id_found',
                'attempts': attempt,
                'matches': matches,
                'searches': all_searches,
            }
        if attempt < max(1, attempts):
            sleep(max(0, delay))
    reasons = sorted({entry['status'] for entry in all_searches})
    return {
        'schema': SCHEMA,
        'message_id': message_id,
        'found': False,
        'reason': 'not_found_or_blocked:' + ','.join(reasons)[:150],
        'attempts': max(1, attempts),
        'matches': [],
        'searches': all_searches,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description='read-only Message-ID readback')
    parser.add_argument('--message-id', required=True)
    parser.add_argument('--json', action='store_true')
    parser.add_argument('--retries', type=int, default=1)
    parser.add_argument('--delay', type=int, default=5)
    parser.add_argument('--folders', default='INBOX')
    args = parser.parse_args(argv)
    folders = [item.strip() for item in args.folders.split(',') if item.strip()] or ['INBOX']
    payload = readback(args.message_id, attempts=max(1, args.retries), delay=max(0, args.delay), folders=folders)
    print(json.dumps(payload, ensure_ascii=False))
    return 0 if payload.get('found') else 1


if __name__ == '__main__':
    sys.exit(main())

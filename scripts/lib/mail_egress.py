#!/usr/bin/env python3
"""单一出口（single egress）闸：SMTP 只允许由 seat-mail relay 建立。

背景（owner 2026-11-30 部署令；Deep 11-30 报告）：席位各持 SMTP 授权码时，
可以直接绕过 seat-mail 队列发信（11-29 xai 席位十几分钟 33 封，账本只有 1 条）。
收敛规则：

1. 只有两类进程允许真正 login SMTP：
   - seat-mail relay（workflow 名 "Seat mail relay (any seat to any seat)"，或
     seat-mail.mjs 派生的子进程显式带 MAIL_EGRESS_SCOPE=relay）。
2. 其余任何调用方一律「降级为排队」，不再直发：
   - 首选开一张 `mail:send` 卡（需要 issues:write）；
   - 卡片不可用时写 `knowledge/results/seat-mail/outbox/<id>.json` 并推送
     （需要 contents:write），由 relay 下一轮（<=30 分钟）发出；
   - 两条通道都不可用 → `blocked_no_egress_transport` 并非 0 退出，绝不静默直发。

不打印、不落盘任何凭据；正文只进队列（公开仓库内的邮件正文按项目既有口径处理）。
"""
import datetime
import hashlib
import json
import os
import re
import subprocess
import urllib.error
import urllib.request

RELAY_WORKFLOW_NAME = 'Seat mail relay (any seat to any seat)'
RELAY_MARKER = 'relay'
# 2026-12-01 owner 部署令：日报必须每天自动发出，不能只依赖 30 分钟 relay cron
# （GitHub schedule 会丢触发；11-30 日报排队后 relay 连续 0 条，owner 收不到信）。
# 日报工作流是固定发件人 + 固定收件人的受限出口：允许带显式 scope 标记直发。
DAILY_REPORT_MARKER = 'daily_report'
DAILY_REPORT_WORKFLOWS = frozenset({
    'Daily ops merge and report mail',
    'Deep Superagent daily evidence supervision',
})
QUEUE_LABEL = 'mail:send'
DEFAULT_REPO = 'ltzyz2181-collab/ltzzz'
OUTBOX_RELATIVE = 'knowledge/results/seat-mail/outbox'
GITHUB_API = 'https://api.github.com'


def egress_decision(env=None):
    """返回 {'allowed': bool, 'scope': 'relay'|'daily_report'|'queued_only', 'reason': str}。"""
    env = dict(os.environ if env is None else env)
    marker = str(env.get('MAIL_EGRESS_SCOPE', '')).strip().lower()
    workflow = str(env.get('GITHUB_WORKFLOW', '')).strip()
    if marker == RELAY_MARKER:
        return {'allowed': True, 'scope': 'relay', 'reason': 'explicit_relay_marker'}
    if workflow == RELAY_WORKFLOW_NAME:
        return {'allowed': True, 'scope': 'relay', 'reason': 'relay_workflow_name'}
    if marker == DAILY_REPORT_MARKER and workflow in DAILY_REPORT_WORKFLOWS:
        return {'allowed': True, 'scope': 'daily_report', 'reason': 'scoped_daily_report_workflow'}
    return {'allowed': False, 'scope': 'queued_only', 'reason': 'egress_scope_required',
            'required': {'MAIL_EGRESS_SCOPE': RELAY_MARKER}}


def _repo_slug(env):
    return str(env.get('GITHUB_REPOSITORY') or DEFAULT_REPO).strip()


def _post_json(url, payload, token, timeout=20):
    data = json.dumps(payload).encode('utf-8')
    request = urllib.request.Request(url, data=data, method='POST', headers={
        'Authorization': 'token ' + token,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'ltzzz-mail-egress',
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, json.loads(response.read().decode('utf-8') or '{}')


def _issue_body(seat, to, subject, body, dedupe_key, in_reply_to, references):
    header = [
        'seat: ' + str(seat or 'unspecified'),
        'to: ' + str(to or ''),
        'subject: ' + str(subject or ''),
    ]
    if in_reply_to:
        header.append('in_reply_to: ' + str(in_reply_to))
    if references:
        header.append('references: ' + str(references))
    if dedupe_key:
        header.append('dedupe_key: ' + str(dedupe_key))
    return '\n'.join(header) + '\n\n---\n\n' + str(body or '')


def enqueue_via_issue(seat, to, subject, body, dedupe_key='', in_reply_to='', references='', env=None):
    env = dict(os.environ if env is None else env)
    token = str(env.get('GITHUB_TOKEN') or env.get('GH_TOKEN') or '').strip()
    if not token:
        return {'status': 'skipped', 'reason': 'no_github_token'}
    try:
        status, payload = _post_json(
            GITHUB_API + '/repos/' + _repo_slug(env) + '/issues',
            {
                'title': ('mail: ' + str(subject or ''))[:240],
                'body': _issue_body(seat, to, subject, body, dedupe_key, in_reply_to, references),
                'labels': [QUEUE_LABEL],
            },
            token,
        )
        if status in (200, 201):
            return {'status': 'queued_issue', 'issue': payload.get('number'), 'url': payload.get('html_url')}
        return {'status': 'skipped', 'reason': 'issue_http_' + str(status)}
    except urllib.error.HTTPError as exc:
        return {'status': 'skipped', 'reason': 'issue_http_' + str(exc.code)}
    except Exception as exc:  # noqa: BLE001 - 网络故障一律回退到文件队列
        return {'status': 'skipped', 'reason': 'issue_transport_' + type(exc).__name__}


def enqueue_via_file(seat, to, subject, body, dedupe_key='', in_reply_to='', references='',
                     env=None, repo_dir=None):
    env = dict(os.environ if env is None else env)
    override = str(env.get('MAIL_EGRESS_REPO_DIR') or '').strip()
    repo_dir = override or repo_dir or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    digest = hashlib.sha256((str(seat) + '\n' + str(to) + '\n' + str(subject) + '\n' + str(body)).encode('utf-8')).hexdigest()[:8]
    entry = {
        'schema': 'ltzzz.seat-mail.outbox.v1',
        'id': stamp + '-' + digest,
        'seat': str(seat or 'unspecified'),
        'to': str(to or ''),
        'subject': str(subject or ''),
        'in_reply_to': str(in_reply_to or ''),
        'references': str(references or ''),
        'dedupe_key': str(dedupe_key or ''),
        'created_at_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'body': str(body or ''),
    }
    rel = OUTBOX_RELATIVE + '/' + entry['id'] + '.json'
    absolute = os.path.join(repo_dir, rel)
    os.makedirs(os.path.dirname(absolute), exist_ok=True)
    with open(absolute, 'w', encoding='utf-8') as fh:
        json.dump(entry, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    try:
        proc = subprocess.run(
            ['node', 'tools/push-receipt-commit.mjs', '--recreate', rel,
             '--message', ('mail queue: ' + entry['id'])[:200]],
            cwd=repo_dir, env={**env, 'PATH': env.get('PATH', os.environ.get('PATH', ''))},
            capture_output=True, text=True, timeout=180,
        )
        if proc.returncode == 0:
            return {'status': 'queued_file', 'path': rel, 'id': entry['id']}
        return {'status': 'failed', 'reason': 'file_push_' + (proc.stderr or '').strip()[-120:], 'path': rel}
    except Exception as exc:  # noqa: BLE001
        return {'status': 'failed', 'reason': 'file_push_' + type(exc).__name__, 'path': rel}


def enqueue_mail(seat, to, subject, body, dedupe_key='', in_reply_to='', references='',
                 env=None, repo_dir=None):
    """把一封本应直发的邮件交给单一出口。先卡片，再文件队列，两者皆不可用则 fail-closed。"""
    issue = enqueue_via_issue(seat, to, subject, body, dedupe_key, in_reply_to, references, env=env)
    if issue.get('status') == 'queued_issue':
        return {**issue, 'transport': 'issue', 'egress': 'queued'}
    file_queue = enqueue_via_file(seat, to, subject, body, dedupe_key, in_reply_to, references,
                                  env=env, repo_dir=repo_dir)
    if file_queue.get('status') == 'queued_file':
        return {**file_queue, 'transport': 'file', 'egress': 'queued', 'issue_skipped': issue.get('reason')}
    return {
        'status': 'blocked_no_egress_transport',
        'egress': 'blocked',
        'issue': issue.get('reason'),
        'file': file_queue.get('reason') or file_queue.get('status'),
        'path': file_queue.get('path'),
        'required': ['issues:write or contents:write for mail:send queue'],
    }


SAFE_SUBJECT = re.compile(r'\s+')


def subject_for_log(subject, limit=80):
    """日志里的主题去掉连续空白并截断，避免把正文塞进日志。"""
    return SAFE_SUBJECT.sub(' ', str(subject or '')).strip()[:limit]


def main(argv=None):
    """CLI：check / enqueue。给 node 侧（task-hub-mail.mjs）复用同一套闸。"""
    import argparse
    parser = argparse.ArgumentParser(description='LTZZZ single egress gate')
    sub = parser.add_subparsers(dest='cmd', required=True)
    sub.add_parser('check')
    pe = sub.add_parser('enqueue')
    pe.add_argument('--seat', default='unspecified')
    pe.add_argument('--to', required=True)
    pe.add_argument('--subject', required=True)
    pe.add_argument('--body-file', required=True)
    pe.add_argument('--dedupe-key', default='')
    pe.add_argument('--in-reply-to', default='')
    pe.add_argument('--references', default='')
    args = parser.parse_args(argv)
    if args.cmd == 'check':
        print(json.dumps({'schema': 'ltzzz.mail-egress.v1', **egress_decision()}, ensure_ascii=False))
        return 0
    with open(args.body_file, encoding='utf-8') as fh:
        body = fh.read()
    result = enqueue_mail(args.seat, args.to, args.subject, body,
                          dedupe_key=args.dedupe_key, in_reply_to=args.in_reply_to,
                          references=args.references, env=os.environ)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if str(result.get('status', '')).startswith('queued') else 3


if __name__ == '__main__':
    raise SystemExit(main())

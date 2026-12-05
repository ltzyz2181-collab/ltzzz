#!/usr/bin/env python3
"""126 收件箱采集（Deep 专用邮箱 qwe2181@126.com，仅 POP3）。

背景：2026-11-30 owner 把 Deep 的发件地址改到 qwe2181@126.com 后，GPT 的裁决回信
随原线程落到该箱。旧采集只扫 Agent Mail（qingqizhu6502@agent.qq.com）与 Gmail，
导致「裁决已回但被记成没回」。本采集只取头部元数据，正文不落盘。

通道事实（docs/2026-11-27-deep-mailbox-126.md）：126 的 IMAP 被风控拒绝
（Unsafe Login），POP3 可用，因此这里走 POP3。

凭据只从仓库外 ~/.config/ltzzz/net126.env（600）读；缺失/登录失败按真实状态
fail-closed，不写成 ok。
"""

import base64
import email
import email.header
import hashlib
import json
import os
import poplib
import re
import sys
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

SCHEMA = "ltzzz.mail-fullbox.v1"
PROVIDER = "net126_pop3"
OUT_DIR = os.environ.get("NET126_OUT_DIR", "knowledge/results/deep-superagent/mail-126")
LOOKBACK_DAYS = int(os.environ.get("NET126_LOOKBACK_DAYS", "30"))
MAX_MESSAGES = int(os.environ.get("NET126_MAX_MESSAGES", "400"))
ENV_FILE = os.environ.get("NET126_ENV_FILE", os.path.expanduser("~/.config/ltzzz/net126.env"))

MONEY_RE = re.compile(
    r"[$￥]?\s*[0-9][0-9,]*(?:[.][0-9]+)?\s*(?:USDC|USD|USDT|usdc|usd|usdt|US\$|\$|元|块|美元|u)",
    re.I,
)
DISPATCH_WORDING = re.compile(
    r"(请裁|请裁决|裁决请求|派单|待裁决|待批|请审批|请拍板|待执行|阻塞|请确认)", re.I
)
TASK_ID_RE = re.compile(r"(LTZZZ-[A-Z0-9][A-Z0-9-]{4,}|GPT-[A-Z0-9][A-Z0-9-]{4,}|DEEP-[A-Z0-9][A-Z0-9-]{4,})")


def sha(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8", "replace")).hexdigest()


def redact_subject(subject: str, limit: int = 72) -> str:
    # 72 字与 mail-fullbox 的短标题上限对齐（intake 会校验 ≤72，超了就是产物不合规）。
    text = " ".join((subject or "").split())
    text = MONEY_RE.sub("<amount>", text)
    return text[:limit]


def decode_header(value) -> str:
    if not value:
        return ""
    out = []
    for part, enc in email.header.decode_header(value):
        if isinstance(part, bytes):
            try:
                part = part.decode(enc or "utf-8", "replace")
            except Exception:
                part = part.decode("utf-8", "replace")
        out.append(part)
    return "".join(out)


def load_env(path: str) -> dict:
    cfg = {}
    if not os.path.exists(path):
        return cfg
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            cfg[key.strip()] = val.strip()
    return cfg


def write_out(payload: dict) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    target = os.path.join(OUT_DIR, "latest.json")
    with open(target, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    print(json.dumps({
        "status": payload.get("status"),
        "count": payload.get("count"),
        "full_box_total": payload.get("full_box_total"),
        "out": target,
    }, ensure_ascii=False))


def fail(status: str, note: str, code: int) -> None:
    now = datetime.now(timezone.utc).isoformat()
    write_out({
        "schema": SCHEMA,
        "at": now,
        "mailbox": "qwe2181@126.com",
        "status": status,
        "provider": PROVIDER,
        "read_only": True,
        "bodies_persisted": False,
        "contains_mail_body": False,
        "count": 0,
        "open_count": 0,
        "full_box_total": None,
        "full_box_unseen": None,
        "window_since": None,
        "window_truncated": None,
        "messages": [],
        "note": note,
    })
    print(f"{status}: {note}", file=sys.stderr)
    sys.exit(code)


def main() -> None:
    cfg = load_env(ENV_FILE)
    host = cfg.get("NET126_POP3_HOST", "pop.126.com")
    port = int(cfg.get("NET126_POP3_PORT", "995"))
    user = cfg.get("NET126_USER")
    auth = cfg.get("NET126_AUTH_CODE")
    if not user or not auth:
        fail("creds_missing", f"缺少 NET126_USER/NET126_AUTH_CODE（查 {ENV_FILE}）", 2)

    try:
        box = poplib.POP3_SSL(host, port, timeout=60)
    except Exception as exc:  # 网络/证书问题与凭据问题分开记
        fail("connect_failed", f"{host}:{port} 连接失败：{exc}", 3)

    try:
        try:
            box.user(user)
            box.pass_(auth)
        except Exception as exc:
            fail("login_failed", f"POP3 登录失败：{exc}", 4)

        total, _size = box.stat()
        since = datetime.now(timezone.utc) - timedelta(days=LOOKBACK_DAYS)
        messages = []
        failures = 0
        start = max(1, total - MAX_MESSAGES + 1)
        for index in range(start, total + 1):
            try:
                _resp, lines, _octets = box.top(index, 0)
            except Exception:
                failures += 1
                continue
            raw = b"\r\n".join(lines)
            msg = email.message_from_bytes(raw)
            subject = decode_header(msg.get("Subject"))
            sender = decode_header(msg.get("From"))
            try:
                dt = parsedate_to_datetime(msg.get("Date"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
            except Exception:
                dt = None
            if dt is not None and dt < since:
                continue
            domain = ""
            at = sender.rfind("@")
            if at >= 0:
                domain = sender[at + 1:].strip(" <>").lower()
            ref = sha(f"{index}|{msg.get('Message-ID') or ''}|{subject}")[:16]
            messages.append({
                "ref": ref,
                "date": dt.isoformat() if dt else None,
                "from_domain": domain,
                "from_sha256": sha(sender.lower())[:32],
                "subject_short": redact_subject(subject),
                "subject_sha256": sha(subject.strip().lower()),
                "unread": None,
                "read_state": "unknown_pop3",
                "status": "unknown",
                "has_dispatch_wording": bool(DISPATCH_WORDING.search(subject)),
                "thread_id": ref,
                "task_ids": sorted(set(TASK_ID_RE.findall(subject)))[:4],
            })
        box.quit()
    except Exception as exc:
        fail("read_failed", f"POP3 读取中断：{exc}", 5)

    messages.sort(key=lambda item: item.get("date") or "", reverse=True)
    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "schema": SCHEMA,
        "at": now,
        "mailbox": "qwe2181@126.com",
        "status": "ok",
        "provider": PROVIDER,
        "read_only": True,
        "bodies_persisted": False,
        "contains_mail_body": False,
        "count": len(messages),
        "open_count": None,
        "open_count_note": "POP3 无已读标记，open_count 不可判定，按 null 记录",
        "full_box_total": total,
        "full_box_unseen": None,
        "full_box_unseen_note": "POP3 不提供未读计数",
        "window_since": since.strftime("%d-%b-%Y"),
        "lookback_days": LOOKBACK_DAYS,
        "window_truncated": total - start + 1 < total,
        "header_batch_failures": failures,
        "dispatch_wording_count": sum(1 for m in messages if m["has_dispatch_wording"]),
        "messages": messages,
    }
    write_out(payload)


if __name__ == "__main__":
    main()

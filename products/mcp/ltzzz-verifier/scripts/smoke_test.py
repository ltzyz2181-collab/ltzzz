#!/usr/bin/env python3
"""Smoke test for ltzzz-verifier MCP server (stdio)."""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(HERE, "..", "server.mjs")


def run() -> int:
    proc = subprocess.Popen(
        ["node", SERVER],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    checks = []

    def call(obj):
        proc.stdin.write(json.dumps(obj) + "\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        return json.loads(line) if line else None

    init = call({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
    checks.append(("initialize", init["result"]["serverInfo"]["name"] == "ltzzz-verifier"))

    listing = call({"jsonrpc": "2.0", "id": 2, "method": "prompts/list", "params": {}})
    names = {p["name"] for p in listing["result"]["prompts"]}
    checks.append(("three prompts", names == {"source_check", "delivery_check", "document_tidy"}))

    missing = call({"jsonrpc": "2.0", "id": 3, "method": "prompts/get", "params": {"name": "source_check", "arguments": {"text": "x"}}})
    checks.append(("missing required rejected", "error" in missing))

    got = call({
        "jsonrpc": "2.0",
        "id": 4,
        "method": "prompts/get",
        "params": {
            "name": "source_check",
            "arguments": {"text": "2024年营收1亿元。", "sources": "年报：9800万元。", "online": "no"},
        },
    })
    text = got["result"]["messages"][0]["content"]["text"]
    checks.append(("prompt carries input", "2024年营收1亿元" in text))
    checks.append(("prompt carries boundary", "不要用常识补" in text))

    res = call({"jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": {"uri": "ltzzz://boundaries"}})
    checks.append(("resource readable", "不补造链接" in res["result"]["contents"][0]["text"]))

    bad = call({"jsonrpc": "2.0", "id": 6, "method": "prompts/get", "params": {"name": "nope", "arguments": {}}})
    checks.append(("unknown prompt rejected", "error" in bad))

    proc.stdin.close()
    proc.wait(timeout=5)

    failed = 0
    for name, ok in checks:
        print(("PASS" if ok else "FAIL"), name)
        failed += 0 if ok else 1
    print(f"{len(checks) - failed}/{len(checks)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(run())

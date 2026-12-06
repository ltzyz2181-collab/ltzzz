---
name: ltzzz-source-verification-checklist
description: Free LTZZZ skill — verify claims against sources before marking work done. No payments, no keys, no wallet actions.
version: 1.0.0-free
license: MIT
---

# LTZZZ Source Verification Checklist (Free)

Use this skill whenever a task, email, or report claims something is **done**, **deployed**, **verified**, or **blocked**.

## Hard rules

1. **Say ≠ proof.** Chat text is not evidence.
2. **One claim → one primary source.** Prefer run id, commit SHA, HTTP status, or on-chain tx.
3. **No secrets.** Never ask for or store API keys, mnemonics, or private keys.
4. **No funds.** This skill never initiates payments, transfers, or refunds.
5. **Free distribution only.** Template copy for skill use; not a paid job board.

## Checklist (run in order)

### A. Identify the claim
- [ ] What exact sentence is being checked?
- [ ] Claim type: `code` | `deploy` | `mail` | `chain` | `policy` | `other`
- [ ] Who made the claim (seat / person)?

### B. Locate a primary source
- [ ] Git commit SHA (40 hex) **or**
- [ ] CI / Actions run id **or**
- [ ] Public URL + HTTP status **or**
- [ ] Receipt path under `knowledge/results/` **or**
- [ ] Explicit `missing_source` (do not invent)

### C. Match scope
- [ ] Same repository / service named in the claim?
- [ ] Same date or run window?
- [ ] Success on a **different** SHA does **not** prove this claim.

### D. Classify result
- [ ] `VERIFIED` — primary source matches claim
- [ ] `DEPLOYED` — code or worker live; runtime proof still thin
- [ ] `BLOCKED` — missing input named (path, run, decision_id)
- [ ] `FAILED` — source exists and contradicts claim

### E. Write a minimal receipt
```
claim:
source:
result: VERIFIED | DEPLOYED | BLOCKED | FAILED
notes:
paid: false
tx_hash: null
```

## Anti-patterns

- Marking done because CI was green on another branch
- Using a screenshot with no URL or run id
- Treating “Owner said OK in chat” as chain or deploy proof
- Filling gaps with guesses

## Testing instructions (marketplace reviewers)

1. Open this file in the public repo.
2. Pick any claim in a sample daily report.
3. Walk A→E; confirm the skill refuses `VERIFIED` without a primary source.
4. Confirm no network call requires secrets.

## Public repo

https://github.com/ltzyz2181-collab/ltzzz/tree/main/skills/ltzzz-source-verification-checklist

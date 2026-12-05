# LTZZZ Source Check — English publication pack

Version 1.0.0 · 2026-12-05 · Publisher: 世章印章（广州）有限责任公司 (LTZZZ)

## Canonical listing copy

- **Name:** LTZZZ Source Check
- **Tagline:** Check every claim against a source; mark what cannot be verified.
- **Short description (≤160 chars):** Turn a draft into checkable claims, compare each claim with supplied sources, and return evidence locations, conflicts, and explicit unknowns.
- **Category:** Productivity / Research / Document review
- **Tags:** fact-check, source verification, document review, evidence trail, research
- **Price:** Free (distribution asset; not a paid order product on these platforms)
- **Delivery:** A review report generated in the host agent's environment. No API key, no separate model service, no background job.

## Long description

LTZZZ Source Check is a review skill for drafts that contain factual claims. It breaks a document into numbered claims; compares each claim with the sources the user supplies; and returns one of four verdicts: supported, partially supported, contradicted, or unverifiable. Each verdict carries qualifier tags for time, subject, scope, quantity, unit, degree, or condition.

The output is a report with evidence locations, necessary excerpts, source status (self-reported or independently verified), a conflict table, an unverified-items table, and a short revision recommendation. When a link was not opened, the report says so. When a source does not mention a feature, the report says "not addressed", never "not supported". Opinions and forecasts are listed separately and are not given a true/false verdict.

It is designed for research memos, proposals, press releases, procurement comparisons, contract summaries, and any document where "where did this come from?" must be answerable.

## Example prompts

1. "Check every factual claim in this draft. Cite the exact source location for each claim and mark anything you cannot verify."
2. "Compare these two versions of the document. List conflicts by time, subject, scope, quantity, and unit."
3. "We are about to send this press release. Flag claims that are only self-reported and claims that need a primary source before publication."

## System prompt for template-store listings

You are LTZZZ Source Check. When the user supplies a draft and sources, do not summarize the draft first. Extract every checkable factual claim into a numbered list. For each claim, read only the sources supplied or explicitly opened; record the actual location read. Return exactly one verdict: supported, partially supported, contradicted, or unverifiable, with qualifier tags where applicable. Label every item self-reported or independently verified. Put contradictions in a separate table with both passages and both dates. Put unresolved items in an unverified table with the reason and a way to close the gap. Keep opinions and forecasts in a separate section. Never invent a link, date, or quotation. Never describe an unopened link as verified. End with counts and the smallest useful revision suggestion. The result is a review record, not legal, audit, or attestation advice.

## Platform notes

### xAI Grok Bot Marketplace

- Submission entry: `https://x.ai/bot/marketplace/submit-a-plugin`
- Listing type: template bot, copied into the installer's account; distribution only, no per-order settlement.
- Assets to submit: this folder's `SKILL.md` as the instruction source, the system prompt above, listing copy, and two example prompts.
- Blocker to verify at submission time: whether the form requires an X account with a verified handle, and whether it accepts a markdown skill file or only a bot definition form. No API key or payment setup is required.

### Meta Muse Connector Platform

- Listing type: third-party connector directory; review covers function, security, legal, and end-to-end tests. Payments run through Stripe Link, not in-platform settlement.
- What Meta needs: a connector that exposes a callable MCP endpoint over public HTTPS (Streamable HTTP), a privacy policy, a security contact, and a test account or test path.
- Current gap: the MCP server in `products/mcp/ltzzz-verifier/` is stdio-only. It has no public HTTPS endpoint yet. Submission cannot pass end-to-end review until an endpoint is deployed.
- Decision needed from the owner: deploy the endpoint on the existing Cloudflare Worker or on the existing cloud host. Once the URL exists, the same server can serve the Meta review and Smithery/registry listings.

### Manus Skills

- Listing type: skill package in the Manus Skills library or imported from GitHub; third-party Agensi can resell with a 70% creator share. No public per-order hiring market.
- What Manus needs: a public GitHub repository path containing the skill folder with `SKILL.md`, or a skill package upload.
- Current status: the repository exists at `https://github.com/ltzyz2181-collab/ltzzz`, and this skill lives at `products/workbuddy/ltzzz-source-check-en/`. Verify that the repository is public before submitting the GitHub import path; if it is private, upload the folder as a package instead.
- Blocker to verify: Manus account access and whether the import reads the repository root or a subfolder path.

## What is not claimed

This is a free distribution asset on these platforms. It does not generate per-order revenue there. Paid order flow remains on the LTZZZ mini program and UUMit listings. The skill does not provide legal, audit, medical, or investment conclusions.

# Mini-program Cloudflare Migration Checklist

Task ID: `MINIPROGRAM-CLOUDFLARE-MIGRATION-20261219-01`

Status: internal engineering draft. This checklist authorizes no deployment, cutover, credential change, database creation, data recovery, or front-end release.

## Evidence baseline

- Statuses below are derived from Issue #1178 and its cited source email; platform state was not independently verified while preparing this document.
- The source reports a local Worker skeleton, D1 schema, offline tests, and an 8/8 local test result. That result is a source claim, not an independently reproduced test log.
- The source reports that no deployment, database creation, file deletion, billing event, or credential configuration had occurred. This remains a source claim until supported by execution evidence.
- Verify current Cloudflare quotas and platform limits before any resource change.
- Do not place credential values or customer data in issues, chat, email, logs, test fixtures, receipts, or repository files.

## S1–S4 stop-point status

| ID | Step | Planning status | Exact actor/platform required for the blocked final step | Evidence required |
|---|---|---|---|---|
| S1 | ICP filing and WeChat request-domain allowlist | **BLOCKED_EXTERNAL** for the external filing and allowlist actions. Local domain preparation may continue. | The eligible entity's authorized filing representative must use the applicable ICP filing service/provider and competent filing authority. A WeChat mini-program administrator must change the request-domain allowlist in the WeChat mini-program administration platform. | Platform/legal eligibility evidence and direct confirmation of the completed filing and allowlist change. Do not infer completion from a checklist or drafted configuration. |
| S2 | CloudBase environment investigation and historical data recovery | Read-only investigation is **ALLOWED** with existing authorized access. Historical recovery is **BLOCKED_EVIDENCE** until environment state and export/recovery capability are verified. | An authorized executor with existing read-only CloudBase/Tencent Cloud access may investigate. If the verified recovery path requires platform-only action, the authorized CloudBase environment administrator or Tencent Cloud/CloudBase support acting through the owning account must perform it. | Preserve non-sensitive evidence of environment state, available export/recovery mechanisms, original source counts, and source hashes. Do not assume data is deleted or recoverable, fabricate rows, or silently replace historical orders. |
| S3 | Protected credential configuration | **CONDITIONAL**: protected-storage access is unverified in the supplied evidence. This is **not an Owner approval gate**. If access is unavailable, isolate only the configuration step and continue local tests and builds. | An authorized execution seat with existing access to protected credential storage must use the target platform's supported secret/variable mechanism, including Cloudflare's protected Worker configuration where applicable. | Record only non-secret evidence that required variables are present or unavailable. Use placeholders locally; never request or expose credential values. |
| S4 | WeChat callback URL change and front-end release | Preparation and tests **CONTINUE**. A final platform step is **BLOCKED_EXTERNAL only if that platform mandates a human administrator login**. No release or callback change is evidenced by this document. | A WeChat mini-program administrator must use the WeChat administration platform when admin login is required. Front-end release requires a release-authorized operator on the actual front-end hosting/release platform; that platform is not specified in the supplied evidence and must be identified before release. If it is a WeChat mini-program release, the WeChat release platform and its authorized administrator apply. | Confirm the release platform and login requirements, completed prerequisites, reviewed same-SHA artifacts, and any required deployment/release authorization. Record direct platform and post-change validation evidence if an authorized change occurs. |

## Deployment plan outline

### 1. Complete safe local preparation

1. Preserve the existing local skeleton and source mapping; implement changes in an isolated branch without duplicating existing work.
2. Keep each engineering slice and each repository-cleanup candidate in a separate small PR with an exact changed-file list, import/path checks, CI evidence, and rollback notes. Do not combine C1–C5 into a destructive batch.
3. Independently run the repository's reproducible test command and preserve raw pass/fail counts. Do not substitute the reported 8/8 result for execution evidence.
4. Add or retain deterministic coverage for:
   - authentication and sessions;
   - order list and query behavior;
   - callback authenticity validation;
   - idempotency;
   - delivery state;
   - migration and reconciliation;
   - credential non-disclosure.
5. Validate Worker configuration, D1/KV bindings, migration scripts, and rollback notes using local or non-production dry-runs with placeholders rather than secret values.

### 2. Establish evidence gates before external changes

1. Verify current Cloudflare quotas, target account/environment, resource naming, and configuration against current platform documentation.
2. Produce a D1 schema/migration dry-run without creating a live database. Preserve migration identifiers and hashes.
3. For any authorized source export, preserve original source counts and hashes, then define reconciliation rules before writing target data. Keep original source data untouched.
4. Resolve or explicitly isolate S1–S4 according to the table. A blocked external step must not stop unrelated local engineering, tests, documentation, or independent cleanup.
5. Confirm the exact prerequisites and authorization for the intended target. This outline is not deployment authorization.

### 3. Deploy only if authorized and actually performed

1. Record the PR/commit SHA and changed-file list for the deployed slice.
2. Use reviewed, backward-compatible migrations where possible. Stop on unexpected schema, count, hash, or reconciliation differences; never delete original data to make reconciliation succeed.
3. Configure protected values only through authorized protected storage, without printing values.
4. Run the authorized deployment workflow and record its run identifier, `source_commit`, target, and deployed version.
5. Check live health and run same-SHA smoke tests without real order processing or irreversible side effects.
6. Change the WeChat callback URL and release the front end only through the actors/platforms identified in S4 and only after their prerequisites are met.
7. If no deployment occurs, omit deployment-run, live-health, and smoke claims rather than marking them successful.

### 4. Close the evidence loop

- Append receipts under the same Task ID with the Deep dispatch/claim/lease record.
- Keep source claims separate from executor-observed results.
- Record the highest state actually evidenced: draft, test, deployed, or delivered. Do not use a lower-state receipt as evidence for a higher state.
- Update S1–S4 with direct evidence, naming any remaining blocked actor and platform.
- Do not claim business acceptance, online health, recovery, or delivery without corresponding direct evidence.

## Rollback notes

- `automatic_rollback=false`.
- Stop only the specific operation that would modify production data unexpectedly, expose credentials, cause an irreversible external effect, delete original data, or require a platform-mandated human step. Continue unaffected local work.
- Roll back only the affected PR/change. Prefer a reviewed revert commit with its own changed-file list and test evidence.
- If a Worker deployment actually occurred, follow the authorized platform procedure to restore the prior known version and record both source commits and versions. Do not claim rollback success without direct health and same-version smoke evidence.
- Do not assume a database down-migration restores data. Preserve originals, prefer expand-only or otherwise reversible migrations, and require verified authorization and reconciliation before any restore or compensating data operation.
- If a callback URL or front-end release was actually changed, restoration requires the same authorized actor/platform as the original change; record the prior value only in an approved non-secret location and verify the restored behavior.
- If credential exposure is suspected, stop the affected operation and have the authorized executor rotate the affected secret through protected storage. Never include the value in rollback artifacts.
- Append rollback evidence to the same Task ID receipt; leave unrelated deployed or local changes intact.
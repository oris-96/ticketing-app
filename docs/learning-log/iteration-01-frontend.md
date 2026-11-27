# Iteration 1: Frontend on S3 + CloudFront + Route 53

Plan: multi-account Org → domain/DNS → Terraform foundations → static site → CI/CD (OIDC) → monitoring.

## Progress

| Phase | Status |
|---|---|
| 0. Account security & Organizations | ✅ Done (2026-11-27): Org, OUs, accounts, SSO, SCPs, org CloudTrail, Budgets, Access Analyzer. Small follow-ups open |
| 1. Domain & DNS (`lanre.cloud`) | ⬜ Not started |
| 2. Terraform foundations | ⬜ |
| 3. Static site module | ⬜ |
| 4. CI/CD with GitHub OIDC | ⬜ |
| 5. Monitoring, ops, cost | ⬜ |

## Log
<!-- One entry per session: date, what we did, what clicked, what didn't, questions to come back to -->

### 2026-11-20: Kickoff
- Interviewed on goals. Decisions: buy a domain through Route 53, multi-account (dev/prod/log-archive), Terraform + GitHub OIDC,
  all drills on (break-it, explain-it, threat model, runbooks/postmortems), docs in the repo.
- Repo initialised (`git init -b main`), `.gitignore` extended (`.DS_Store`, `*.tfplan`, `crash.log`), docs and infra folders created.
- Wrote ADR 0001 (multi-account) → **Accepted**, with my reasoning.
- Read: `docs/concepts/aws-organizations-and-scps.md`
- Picked home region **us-east-1** and domain **lanre.cloud** (availability and price still to check).
- Laptop check: Terraform 1.13.1 ✅, AWS CLI 2.10.1 (old, upgrade it), `gh` CLI missing (needed in Phase 4).
- Root user already has MFA ✅. An IAM user with **long-lived access keys** existed, which is the risk we're removing.

### 2026-11-21: Phase 0, Organizations + Identity Center
**What we did**
1. Enabled **AWS Organizations**. My existing account `<MGMT_ACCOUNT_ID>` (`<mgmt-account-name>`) became the **management account**.
2. Enabled **IAM Identity Center** in us-east-1 (single region, organization instance). Created SSO user `<sso-username>` with MFA.
3. Set up CLI SSO: `aws configure sso` (session `ticketdesk`, profile `ticketdesk-mgmt`).
   Verified with `aws sts get-caller-identity`: the Arn shows `assumed-role/AWSReservedSSO_...`, meaning temporary credentials.
4. **Retired the permanent access key**: deactivated in the console (not deleted yet), confirmed it fails with `InvalidClientTokenId`,
   and removed `[default]` from `~/.aws/credentials`. Commands without `--profile` now fail with "Unable to locate credentials",
   which is a deliberate safety net.
5. Created OUs **Security** and **Workloads**, plus 3 member accounts using Gmail plus-addressing for unique emails:

   | Account | ID | OU |
   |---|---|---|
   | ticketdesk-log-archive | <LOG_ARCHIVE_ACCOUNT_ID> | Security |
   | ticketdesk-dev | <DEV_ACCOUNT_ID> | Workloads |
   | ticketdesk-prod | <PROD_ACCOUNT_ID> | Workloads |

6. Least-privilege access model: added a `ReadOnlyAccess` permission set alongside `adaccess` (both 1h sessions).
   dev = admin; prod and log-archive = read-only by default, admin only when needed.
7. Added CLI profiles `ticketdesk-{dev, prod-ro, prod-admin, logs-ro, logs-admin}`, all sharing one SSO login. All 6 tested ✅.
   See `docs/runbooks/aws-access-sso.md`.

**Decisions**
- Identity Center: **single region (us-east-1)**, **organization instance**.
  - Why not multi-region: it only matters if SSO must survive a full regional outage (large teams). It conflicts with our
    us-east-1-only SCP and adds complexity. Fallback if us-east-1 SSO is down: **break-glass** = root + MFA → `docs/runbooks/break-glass-access.md`.
  - Revisit when: more people depend on SSO, or we add an external IdP.
- Accounts were created in the **console** on purpose. In Phase 2 we'll `terraform import` them, a real-world skill.
- Session length: 1h is a security-over-convenience choice (shorter window if a session is stolen). Read-only could be longer.
- My laptop also has an unrelated profile (`<other-unrelated-profile>`, a different AWS account), left untouched.
  Lesson: multiple profiles create **wrong-account risk**. Guards: named profiles, `-ro`/`-admin` in the name, `get-caller-identity`
  before acting, and later Terraform `allowed_account_ids`.

**What clicked**
- Access key = permanent house key, SSO = hotel key card that expires.
- The email on each account *is* its root user. Whoever controls the inbox controls root, so Gmail needs strong 2-step verification.

**Things I could do better**
- My permission set is named `adaccess`. It works, but names appear in CloudTrail and alerts, so self-explanatory names
  (`AdministratorAccess`) help whoever reads the logs during an incident.

**Follow-ups**
- [x] Deleted the deactivated IAM access key ``AKIA…` (ID redacted) (2026-11-27). Last used 2026-10-12, so nothing depended on it
- [x] Decided to **keep** IAM user `<legacy-admin-user>` (2026-11-27). It still has `AdministratorAccess` + Billing policies, a console
  password with MFA, no keys; last activity 2026-11-21. **Accepted risk:** a permanent admin login into management (no SCPs apply there)
- [ ] Compensating controls for `<legacy-admin-user>`: alarm on its `ConsoleLogin` (with the `breakglass` alarm); review in Access Analyzer;
  revisit keeping it once Billing access via SSO is confirmed
- [x] Upgrade AWS CLI → 2.42.4 arm64 (2026-11-27)
- [x] Install `gh` → 2.106.0 via Homebrew (2026-11-27)
- [x] `gh auth login` (2026-11-27): token in macOS Keychain; scopes `repo`, `read:org`, `gist`, `workflow`
- [ ] Gmail: confirm 2-step verification; add a filter for the member-account root emails
- [x] Drill: `ec2 run-instances --dry-run` with prod-ro vs dev (results below)
- [x] Create `breakglass` IAM user in management. Switch into dev and back tested ✅
- [x] **Finding (self-reported):** `breakglass` was created without MFA → MFA assigned ✅
- [x] Add `aws:MultiFactorAuthPresent` condition to the `breakglass-assume-only` inline policy (console). CLI re-audit confirms ✅
- [ ] Re-test breakglass → dev switch with MFA after the policy change
- [ ] `breakglass` login alarm (after org CloudTrail exists)
- [x] SCP guardrails: canary on dev → Root ✅
- [x] ADR 0002 Accepted
- [x] Org CloudTrail (2026-11-27, see below)
- [x] IAM Access Analyzer → Budgets (2026-11-27, see below)
- [ ] Later: centralized root access management (remove root credentials from member accounts)

**Drill: does read-only really block changes?** (`aws ec2 run-instances --dry-run ...`)

| Profile | Result | Meaning |
|---|---|---|
| `ticketdesk-prod-ro` | `UnauthorizedOperation ... because no identity-based policy allows the ec2:RunInstances action` | Blocked by **implicit deny**: nothing said yes |
| `ticketdesk-dev` | `DryRunOperation: Request would have succeeded, but DryRun flag is set` | Allowed. With `--dry-run`, success is reported as an "error" |

- Lesson: same person and same command, but a different role/account gives a different result. That's least privilege in action.
- Reading AWS errors: **"no identity-based policy allows"** = implicit deny → add the missing permission if that's intended.
  **"explicit deny in a service control policy"** = a deliberate guardrail → don't work around it, read the SCP.
- The `Encoded authorization failure message` hides policy details from attackers. An admin decodes it with
  `aws sts decode-authorization-message --encoded-message ...` (drill for later).
- `--dry-run` is a safe way to test permissions without creating anything (EC2 supports it, many services don't).

### 2026-11-26 → 27: Phase 0, organization CloudTrail
**What we did**
1. Answered the CloudTrail primer questions (review in Checkpoint answers below). Wrote **ADR 0003** → Accepted.
   My calls: SSE-S3 (not KMS), no Object Lock (SCP instead), 1-year retention. Changed my mind on Glacier after the review.
2. **Bucket** `ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>` in log-archive: Block Public Access, BucketOwnerEnforced, versioning, SSE-S3,
   lifecycle (365 days, noncurrent 90 days), bucket policy (CloudTrail only, our trail only via `aws:SourceArn`, HTTPS only).
   Every setting read back from AWS afterwards ✅. Policy `IsPublic: false` ✅
3. **Trail** `ticketdesk-org-trail` from management: org trail, all regions, management events (read+write), integrity validation.
   `IsLogging: true` from 2026-11-27 10:08 (local). First log files after ~6 minutes from mgmt and dev; digests in every region.
4. **SCP** `log-archive-protection` (`<SCP_LOG_ARCHIVE_ID>`) attached to the **Security OU** (only log-archive in it).
   Files: `infra/org/cloudtrail/` and `infra/org/scps/log-archive-protection.json`.

**Drills** (prediction → result)

| # | Drill | My prediction | Actual | Match? |
|---|---|---|---|---|
| 1 | `stop-logging` on the org trail from **dev** | Explicit SCP deny, policy named, SCP checked first | `AccessDenied: You do not have permission to operate on this resource`. No policy named; trail still logging | ½ |
| 1b | `stop-logging` on a made-up trail **in dev's own account** | (extra test) | Explicit SCP deny, `<SCP_BASELINE_ID>` (baseline), *not* "trail not found" | — |
| 2 | Change the bucket lifecycle as log-archive **admin** | First "no policy named", then changed to "named" | Explicit SCP deny naming `<SCP_LOG_ARCHIVE_ID>` | ✅ (revised) |
| 3 | Delete a log file as log-archive **admin** | Explicit SCP deny, policy named | Explicit SCP deny `<SCP_LOG_ARCHIVE_ID>`; file still there (7112 bytes) | ✅ |
| 4 | Read a log file as log-archive **read-only** | Allowed | Allowed: 11 events in the file | ✅ |
| 5 | `validate-logs` from log-archive | (unsure) | First failed: org trails need `--account-id`. With it: `1/1 digest files valid` | — |
| 6 | Find drill 1 and 1b in the logs | — | Both found: who (my SSO role in dev), IP, `aws-cli/2.10.1`, `AccessDenied` and each error message | ✅ |

**What I learned**
- **Two locks on the org trail.** CloudTrail itself refuses any change to an org trail from a member account (the vague error,
  no policy ARN). The baseline SCP is the second lock, protecting trails *inside* member accounts (1b).
  An error names **one** control, not every control protecting you.
- **Permission checks happen before AWS looks for the resource** (1b: SCP deny on a trail that doesn't exist).
- **Reading errors:** a policy ARN in the error = IAM/SCP. A vague "no permission on this resource" = usually the service's own rule.
- **Predict by asking "which lock applies here?"** Drill 2 differs from drill 1 because log-archive *owns* the bucket, so only the SCP could stop it.
- **Failed attempts are evidence.** Drill 6 showed who, from where, with what tool and why it was denied. The old CLI version is visible in every event (`userAgent`).
- Org trail logs for **every** account (management too) go under `AWSLogs/<org-id>/<account>/`. The `AWSLogs/<mgmt-id>/` path only gets setup markers.
- **No logs ≠ broken.** prod had no files because nothing happened there. Digests arriving hourly prove the trail is still alive.
- Pasting commands with `# comments` into zsh fails (`Unknown options`), because interactive zsh doesn't treat `#` as a comment. I missed the
  wrong-account check because of this. It was verified afterwards (bucket owner = <LOG_ARCHIVE_ACCOUNT_ID>). The README is fixed.
- Safe drill design: test the *action* without a harmful payload (drill 2 sent our own 365-day rules, not a 1-day expiry).

**Follow-ups**
- [ ] Alarms on `StopLogging`/`DeleteTrail`/`UpdateTrail` in management + `breakglass` sign-in (needs CloudWatch Logs or EventBridge, Phase 5 or sooner)
- [ ] Phase 2: `terraform import` the bucket, trail and SCP

### 2026-11-27: Phase 0, Budgets + IAM Access Analyzer + housekeeping
I asked Claude to set these up on sensible defaults and document them (no primer-first round this time).
Docs: [ADR 0004](../adr/0004-budgets-and-access-analyzer.md), primers `concepts/aws-budgets.md` and `concepts/iam-access-analyzer.md`,
build notes `infra/org/budgets-and-analyzer/README.md`.

**What we did**
1. **Deleted** the old inactive access key ``AKIA…` (ID redacted). **Kept** IAM user `<legacy-admin-user>` (my choice; accepted risk, see follow-ups).
2. Checked spend: **$0.00** for October and November. Cost Explorer works through my SSO role, so **billing access via SSO works**
   (that was the open question about keeping `<legacy-admin-user>` for billing).
3. **Budget** `ticketdesk-monthly-cost`: $10/month, emails at actual $1 / $5 / $10 and forecast $10. Kept the old `My Monthly Cost Budget` ($100) as a backstop.
4. **Access Analyzer**: trusted access on, org analyzer `ticketdesk-org-external-access` in us-east-1. First scan: `CREATING` for ~13 minutes, then `ACTIVE`.
   Scanned 34 IAM roles + 2 buckets across all 4 accounts.
5. **Upgraded AWS CLI** 2.10.1 (x86_64, ran via Rosetta) → **2.42.4 (arm64)** with the signed official installer. Profiles and SSO untouched.

**Access Analyzer results: 6 findings, all expected**

| Resource | Finding? | Why |
|---|---|---|
| CloudTrail log bucket | No | Only the CloudTrail *service* can write, for our trail only |
| `OrganizationAccountAccessRole` (each member) | No | Trusts management, which is inside the zone of trust (the org) |
| `AWSReservedSSO_*` roles (6: adaccess + ReadOnlyAccess) | **Yes** | Trusted by the SSO **SAML provider**. Federated identity = outside IAM = external. None public |

**What I learned**
- **A finding is a question, not a verdict.** These 6 are my own front doors. The work is confirming intent, then making sure *new* findings stand out.
- **Federated = external.** The Phase 4 GitHub OIDC role will be a finding too, and that's the one whose conditions must be tight.
- **Budgets warn, they don't stop.** Prevention is still no-access-keys + region-lock. A $1 alert matters on a $0 account: the first dollar is the interesting event.
- **Tooling friction is real:** an old CLI lacked `list-findings-v2`; zsh doesn't split `$VAR` into options; `sudo` can't prompt inside Claude Code's `!` (use your own terminal or the installer window).

**Follow-ups**
- [x] Archive rule `intended-sso-role-federation` created and applied (2026-11-27): **0 active, 6 archived**. It matches only roles under
  `aws-reserved/sso.amazonaws.com/` (only SSO can create those) **and** trusted by an `AWSSSO_` SAML provider **and** not public.
  All three must match, so a look-alike provider on a normal role, or anything public, still shows up.
- [ ] Drill (Phase 1): confirm the $1 budget alert email arrives when the domain is bought

**First commit: redact before publishing**
- Before the first commit, replaced account IDs, Org ID, SCP IDs, usernames, the old key ID, another company's profile name and the
  root-email pattern with placeholders (`<MGMT_ACCOUNT_ID>`, `<legacy-admin-user>`…). Real values: `private/environment.md` (git-ignored).
- Why *before* the first commit: **git never forgets.** Deleting a value in a later commit leaves it in history; removing it then means rewriting history.
- What's sensitive here isn't secret keys (none were in the repo) but **reconnaissance value**: IDs + usernames + "here's the accepted risk" = an attacker's map.
- Kept on purpose: policy contents and design reasoning (security shouldn't depend on hiding how it works), the generic `breakglass` name, the domain (public once live).
- Commits use GitHub's noreply email, so my real address isn't in history.
- Published as a **public** repo: https://github.com/oris-96/ticketing-app (2026-11-27). GitHub secret scanning and push protection
  are on (push protection blocks a push that contains a recognised secret). Dependabot security updates are off; decide whether to enable them.
- [ ] Drill (Phase 4): check the GitHub OIDC role's finding and conditions before first use

## Checkpoint answers (my words → corrections)

**ADR 0001: which option and why?**
- Mine: Option 3, for learning value, production standard, security, separation of concerns, logging, smaller blast radius and reuse.
- Review: strong reasoning. Gaps: an ADR must reject the *closest* alternative explicitly (Control Tower), and say why tags aren't
  enough (they're not a security boundary). Lesson: **an ADR is judged by how well it rejects the other options, not just by how well it argues for the pick.**

**Q: dev admin has AdministratorAccess, but an SCP denies `s3:*`. Can they create a bucket?**
- Mine: No. The SCP is a broader control set at the organization level, so the member account's permission can't succeed.
- Correct. More precise wording: *"No. An explicit deny anywhere always wins. And an SCP is a **ceiling**: IAM can only grant what the SCP allows.
  AdministratorAccess means 'everything the SCP lets you do'."*
- Nuances to know: SCPs **don't apply to the management account**, and they don't apply to service-linked roles.
  That's one reason we keep the management account empty.

**Q: Why keep CloudTrail logs in a separate account?**
- Mine: So that if a member account is compromised, the evidence is still in a separate account.
- Correct. Add: an attacker with admin in prod would try `StopLogging` or delete the log bucket to cover their tracks.
  A separate account, plus an SCP that denies disabling CloudTrail, plus a locked-down bucket policy stops both.
  This idea is called **separation of duties**: the people who run prod aren't the people who can alter its audit trail.
  A bonus: one central place to search logs from every account during an investigation.

**SCP design: Q1. Which 3–4 rules should no building manager be able to break?**
- Mine: (a) no deleting the things that guard evidence of actions in prod, (b) no leaving the organization, (c) no deleting accounts.
- Review:
  - (a) ✅ Excellent. Protecting the audit trail is the #1 guardrail everywhere.
  - (b) ✅ Excellent. An account that leaves the org escapes **every** SCP at once.
  - (c) Right instinct, but there's a twist. Accounts are closed **from the management account**, and **SCPs don't apply to the management account**.
    So no SCP can stop it. The real protection is keeping the management account locked down: SSO + MFA, very few admins, nothing running there.
    Lesson: **a control has to live where the risk actually is**, which isn't always where you'd expect.
- What a senior engineer would add:
  - **Block the root user** in member accounts (everything goes through SSO; root is break-glass only).
  - **Block creating IAM users and access keys.** We removed permanent keys, so nobody (including an attacker) can bring them back.
  - **Protect the admin roles** (`OrganizationAccountAccessRole`, SSO roles) so nobody can tamper with how we get in or lock us out.

**SCP design: Q2. What happens to global services (IAM, CloudFront, Route 53) under a "deny outside us-east-1" rule?**
- Mine: us-east-1 is local, and global also includes us-east-1, so those services will still work.
- Review: **half right, and partly by luck.**
  - True: global services send their API calls *through* us-east-1, so with us-east-1 as the only allowed region they'd mostly keep working.
  - The trap: if the home region were London (`eu-west-2`), a careless "deny everything outside eu-west-2" rule would **break
    IAM, CloudFront and Route 53 completely**. This is a famous real-world outage cause.
  - Not every global service reports us-east-1 (e.g. Global Accelerator reports us-west-2).
  - **The robust pattern:** "deny everything outside the allowed regions, *except* this list of global services" (`NotAction`).
    It keeps working even if we add a second region later.

**SCP design: Q3. Which OUs should get stricter rules?**
- Mine: prod and security accounts should get stricter rules.
- Review: ✅ Correct. Refinement: **don't build structure before you need it.** Prod has nothing in it to protect yet.
  Prod-only rules (e.g. "only the pipeline may change the site") come in Phases 3–4. That's when we decide whether to
  split `Workloads` into `Prod` and `NonProd` OUs. Until then, every member account gets the same baseline.
  log-archive will get its own extra rules once its log bucket exists.

**Q: `DenyRootUser` blocks member root. How do you get into prod if SSO is down?**
- Mine: access the member account from the management account using root access.
- Review: right direction (go through management), but **the root user can't assume or switch roles**, so that exact path
  fails. My own runbook had this mistake too. Fixed in `docs/runbooks/break-glass-access.md`.
- Correct path: a dedicated **break-glass IAM user** in management (console + MFA, no keys, can only switch into
  `OrganizationAccountAccessRole`, alarm on every login) → Switch role into prod.
  Last resort: management root detaches the SCP from one account → reset that account's root via email → re-attach.
- Why an IAM user when we banned them? It's a **documented exception** with compensating controls (MFA, no keys,
  minimal permissions, alerting). SCPs don't apply to management, so the ban doesn't block it.
- Lessons: **test runbooks before you need them**; root has odd limits (no role switching); every rule needs a known, controlled exception path.

**Break-glass user: build → test → audit**
- Functional test: signed in as `breakglass`, switched into dev, switched back ✅
- Self-reported finding: **no MFA** after creation, so a password alone = admin in every member account. Fixed by assigning MFA.
- CLI audit (2026-11-21): access keys 0 ✅ · MFA 1 ✅ · groups none ✅ · inline `breakglass-assume-only` (assume `OrganizationAccountAccessRole` only)
  · managed `IAMUserChangePassword`, **auto-attached by the console** (lets the user change its own password; kept for rotation).
- ✅ Done: the policy itself now requires MFA (`"Condition": {"Bool": {"aws:MultiFactorAuthPresent": "true"}}`).
  MFA on the user protects the *login*; the condition protects the *role switch*. Two independent locks = **defense in depth**.
- Lessons: **"it works" ≠ "it's secure"**, so always audit the configuration after the functional test. Consoles add things silently
  (like `IAMUserChangePassword`), which is a reason to verify with the CLI and later manage this in code.
- Also learned: an expired SSO session (`Token has expired and refresh failed`) is the short session length working as designed → `aws sso login --sso-session ticketdesk`.

**Drill: SCP canary on dev** (SCPs enabled, `baseline-guardrails` + `region-lock` attached to `ticketdesk-dev` only)

| # | Command (`--profile ticketdesk-dev`) | My prediction | Actual | Match? |
|---|---|---|---|---|
| 1 | `ec2 describe-instances --region eu-west-1` | Denied (explicit, SCP) | `UnauthorizedOperation ... explicit deny in a service control policy ... <SCP_REGION_LOCK_ID>` (region-lock) | ✅ |
| 2 | `iam create-user --user-name scp-test` | Denied (explicit, SCP) | `AccessDenied ... explicit deny in a service control policy ... <SCP_BASELINE_ID>` (baseline-guardrails) | ✅ |
| 3 | `sts get-caller-identity --region eu-west-1` | Denied (explicit, SCP) | **Succeeded** | ❌ |
| 4 | `ec2 describe-instances --region us-east-1` | Allowed | `{"Reservations": []}` | ✅ |

What I learned:
- **The error names the policy.** `<SCP_REGION_LOCK_ID>` = region-lock, `<SCP_BASELINE_ID>` = baseline-guardrails. In a company, that ID tells you
  whose guardrail you hit. Explicit SCP deny = don't work around it, ask why it exists.
- **#2 was caught by the baseline, not the region lock.** IAM is global and exempted from the region lock. Two guardrails, separate jobs.
- **Error codes vary by service** (`UnauthorizedOperation` for EC2, `AccessDenied` for IAM), so read the sentence, not just the code.
  IAM errors now include a link/authorization ID with full details.
- **#3 surprise:** (a) `sts:*` is deliberately exempted, because STS hands out every temporary credential (SSO, role switching, OIDC)
  and tools call it regionally, so blocking it breaks logins. (b) `GetCallerIdentity` **can't be denied by any policy at all**, by AWS design,
  so "who am I?" always works for debugging.
- Big lesson: **"deny everything outside us-east-1" never truly means everything.** Global services, exemptions and special APIs slip through.
- My admin role allows `ec2:*` and `iam:*`, but the SCP ceiling still wins. That's the theory from the primer, now seen for real.

**SCP rollout: dev (canary) → Root**
- Attached both SCPs to the Root first, *then* detached them from dev (the other order leaves dev briefly unprotected).
- CLI check: `baseline-guardrails` (`<SCP_BASELINE_ID>`) and `region-lock` (`<SCP_REGION_LOCK_ID>`) are attached to **Root only** ✅
- `ec2 describe-instances --region eu-west-1` → explicit SCP deny from **both** `ticketdesk-prod-ro` and `ticketdesk-dev` (inherited from Root) ✅
  - The prod result is meaningful because ReadOnlyAccess *does* allow DescribeInstances, so the deny can only come from the SCP.
- Pattern learned: **canary rollout**. Test a risky change on the least important target, then expand. Same idea later for deploys.

**Q: Do Root-attached SCPs affect the management account?**
- Mine: No.
- ✅ Correct. Why: the management account controls the SCPs themselves. If they could restrict it, a bad policy could lock you out of
  the only place to fix it. Consequence: management has **no guardrails**, so keep it empty and tightly controlled (SSO + MFA, breakglass).
  It's the most powerful account: whoever controls it controls the whole org.
**CloudTrail primer: interview questions (2026-11-26)** (`docs/concepts/cloudtrail.md`)

| # | Question | Mine (summary) | Review |
|---|---|---|---|
| 1 | Event history vs a trail | History keeps ~90 days; a trail ships logs to S3 in log-archive and keeps them longer | ✅ Add: event history is **per account and per region** and stays **inside the account being watched**. A trail can be **all regions, all accounts** and sends copies out. A trail only records from the day it's created, so you can't go back and recover evidence |
| 2 | Management vs data events | Management (logins, CRUD, SSO) = first copy free; data (Lambda invoke) = paid per event | ✅ Precise version: management = **control plane** (create/change/delete/describe *resources*); data = **using** a resource (S3 Get/PutObject, Lambda Invoke). "CRUD" is ambiguous because reading an S3 *object* is a data event. **When to pay:** when you need to answer "who read this?", e.g. exfiltration from a bucket of customer data or secrets. Turn it on for those buckets only, not everything. "First copy free" = one trail; a second trail logging the same management events is charged |
| 3 | Why a separate account? | Member accounts can't tamper with the org trail; keep evidence in the **management** account | ⚠️ Mostly right, **one mistake**: the **trail** is in management, but the **evidence (the bucket) is in log-archive**. Keeping logs in management would mean the one account with no SCPs also holds the evidence. Precise: a member account can **see** the org trail but **can't change, stop or delete it** (only management can), even without our SCP. The SCP backs that up and stops members creating rogue trails or changing their own |
| 4 | Three ways to hide | Delete/Update/StopLogging → SCP; PutEventSelectors → SCP; edit log files → integrity validation; lifecycle rule → restrict who can change it + Object Lock | ✅ Excellent, five of them, including the sneaky lifecycle one. Gaps: (a) **SCPs don't cover management**, and that's where the org trail lives, so whoever controls management can still stop it. The defenses there are few admins, MFA, an alarm on `StopLogging`/`DeleteTrail`, and the bucket being in another account. (b) The API is `UpdateTrail`, not "PutTrail". (c) **Acting in a region nobody watches** is another trick; a **multi-region** trail plus region-lock covers it |
| 5 | What integrity validation proves | Proves the files weren't tampered with, because the hashes match | ✅ But it's circular. Precise: hourly **digest files** list a SHA-256 hash for every log file and are **signed by CloudTrail's private key**. Each digest also chains to the previous one. It proves log files were not **modified, deleted or forged after delivery**. Limits: it **detects**, it doesn't **prevent** (Object Lock prevents), and it says nothing about events that never got logged. Checked with `aws cloudtrail validate-logs` |

Lessons:
- **Know where each piece lives.** The trail (the camera) lives in management; the footage (the bucket) lives in log-archive. Mixing those up is a common interview slip.
- **Detect vs prevent:** integrity validation *detects*; Object Lock and SCPs *prevent*. Good designs use both.
- The management account is the weak spot again (same lesson as the SCP review), so it needs alarms, not just guardrails.

## Things I'd explain differently next time
- Diagrams: plain-text (ASCII) first. Mermaid source shows up as code in an editor or terminal.

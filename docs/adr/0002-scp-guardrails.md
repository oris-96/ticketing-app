# ADR 0002: Baseline SCP guardrails and region lock

- **Status:** Accepted (2026-11-21, after a canary on dev and rollout to Root, verified by drills)
- **Date:** 2026-11-21
- **Primer:** [AWS Organizations & SCPs](../concepts/aws-organizations-and-scps.md)
- **Policies:** [`infra/org/scps/`](../../infra/org/scps/) (line-by-line walkthrough in its README)

## Context
We now have an Organization with log-archive, dev and prod accounts. Admins in those accounts (or an attacker who
steals an admin session) can currently do anything, including turning off logging, leaving the org, or creating
permanent access keys. We want a small set of rules that **no one inside a member account can break**.

## Options considered
1. **No SCPs:** rely on IAM permissions only.
2. **Baseline SCPs at the Root** (apply to every member account) + region lock. Add OU-specific rules only when there's something to protect.
3. **Separate, detailed SCPs per OU from day one** (Prod / NonProd / Security).
4. **Control Tower guardrails:** AWS-managed SCPs and Config rules.

## Decision
**Option 2.** Two policies, attached at the organization **Root**:

| Policy | What it stops |
|---|---|
| `baseline-guardrails.json` | Leaving the org · disabling CloudTrail/Config/GuardDuty/Access Analyzer · using the root user · creating IAM users or access keys · tampering with the admin access roles |
| `region-lock.json` | Using any region other than us-east-1, with global services (IAM, CloudFront, Route 53, STS…) exempted |

### Why not the others
- **Option 1:** IAM can be changed by anyone with admin in the account. That's exactly the person a guardrail must also restrict.
- **Option 3:** prod and log-archive have nothing to protect yet. Rules for resources that don't exist are guesses, and they add
  quota pressure (max 5 SCPs per target). We'll add OU-specific rules in Phases 2–4.
- **Option 4:** same reason as ADR 0001. It hides the mechanics we want to learn.

## Consequences
- ✅ Logging, org membership and our access path are protected even from account admins.
- ✅ No new long-lived keys can appear, which locks in the work from Phase 0.
- ✅ Unused regions can't be used for crypto-mining or hiding resources (common in compromised accounts).
- ❌ Member root can't do anything, including the few root-only tasks. Break-glass for member accounts goes through a
  `breakglass` IAM user in management that switches into `OrganizationAccountAccessRole` (root itself can't switch roles).
  Last resort: detach the SCP from one account, then re-attach. See `docs/runbooks/break-glass-access.md`.
- ❌ If we ever need another region, or a global service that isn't on the exemption list, we must update `region-lock.json` first.
- ❌ **Doesn't protect against the management account.** SCPs never apply there. Mitigation: SSO + MFA, no workloads, minimal admins.

## Known limits (things SCPs can't do)
- No effect on the management account or on service-linked roles.
- An SCP never *grants* permissions. It only sets the ceiling.
- Max 5 SCPs attached per target (`FullAWSAccess` counts as one); max 5,120 characters per policy.

## Revisit when
- We add a region, split the Workloads OU, create the log-archive bucket (add a Security-OU rule), or adopt Control Tower.

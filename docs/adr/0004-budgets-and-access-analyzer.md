# ADR 0004: Cost alerts (AWS Budgets) and external-access detection (IAM Access Analyzer)

- **Status:** Accepted (2026-11-27). Built the same day. Decisions made by Claude on sensible defaults at my request ("set it up and document it")
- **Date:** 2026-11-27
- **Primers:** [AWS Budgets](../concepts/aws-budgets.md) · [IAM Access Analyzer](../concepts/iam-access-analyzer.md)
- **Build notes:** [`infra/org/budgets-and-analyzer/`](../../infra/org/budgets-and-analyzer/README.md)

## Context
Phase 0's last two items. We have guardrails (SCPs) and evidence (CloudTrail), but nothing tells us when:
1. **money** is being spent unexpectedly (a mistake or stolen credentials), or
2. something is **shared outside the organization** (a bucket or role policy that's too open).
Goal for this iteration: near-zero cost. Current spend: **$0.00** (October and November 2026).

## Decision 1: Budgets
- New budget **`ticketdesk-monthly-cost`**: $10/month (COST), in the **management account**, so consolidated billing covers every account.
- Alerts to the management account's email at: **ACTUAL > 10% ($1)**, **ACTUAL > 50% ($5)**, **ACTUAL > 100% ($10)**, **FORECASTED > 100%**.
- The pre-existing **`My Monthly Cost Budget`** ($100; alerts at 85%/100% actual, 100% forecast) is **kept as a backstop**. Two budgets are free.

Why $10 and a $1 alert: on a $0 account, the *first dollar* is the interesting event. The domain (Phase 1) will be the first real
charge and is expected: it'll trip the $1 alert, which also proves the alerts work.

Rejected: budget actions (auto-applying a deny SCP can break things; overkill now), Cost Anomaly Detection (needs history),
CloudWatch billing alarm (older, fewer features).

## Decision 2: Access Analyzer
- **One organization analyzer**, `ticketdesk-org-external-access`, type `ORGANIZATION`, in **us-east-1**, created from the **management account**.
- Trusted access enabled for `access-analyzer.amazonaws.com`.
- **External access only** (free). Zone of trust = the whole organization, so normal cross-account access inside the org
  (e.g. `OrganizationAccountAccessRole`, CloudTrail writing to log-archive) isn't reported.

| Option | Why not (now) |
|---|---|
| Delegated administrator in a security-tooling account (AWS best practice) | We don't have a security-tooling account. Putting it in log-archive would mix jobs (log storage vs tooling) |
| Per-account analyzers | Must remember for new accounts; noisier |
| Unused-access analyzer | Paid per role/user per month |
| Analyzers in other regions | Region-lock blocks regional resources outside us-east-1. IAM roles are global and are analysed in us-east-1 |

## Consequences
- ✅ Email within hours (billing lag) of the first unexpected dollar, anywhere in the org.
- ✅ Continuous check for anything shared outside the org, ready before Phase 3 (CloudFront bucket) and Phase 4 (GitHub OIDC role).
- ✅ Both are free.
- ❌ Budgets **warn, they don't stop** spending. Prevention stays with no-access-keys + region-lock SCPs.
- ❌ The analyzer lives in management (more reasons to log in there); SCPs don't protect it there.
- ✅ Archive rule `intended-sso-role-federation` hides the 6 expected SSO-role findings, so the active list is **empty** and any new finding stands out.
- ❌ An archive rule is a blind spot by design. Its filter is narrow (SSO-only role path + SSO SAML provider + not public); review it if SSO setup changes.
- ❌ Findings need a human to review them. Nobody is paged; we look when we check in (later: EventBridge → email).

## Revisit when
- We add a security-tooling account → delegate Access Analyzer administration there.
- Spend becomes regular → raise the budget, add per-account or per-service budgets, turn on Cost Anomaly Detection.
- Phase 4 OIDC role exists → check the analyzer has no finding for it (drill).
- Phase 5 monitoring → send new findings and budget alerts to the same alert channel as CloudTrail alarms.

# Architecture

_Living document: updated at the end of every phase._

## Current state (Iteration 1, Phase 0 done 2026-11-27)

```
 AWS Organization <ORG_ID>  (management account: <MGMT_ACCOUNT_ID> "<mgmt-account-name>")
 │   • Organizations, IAM Identity Center (us-east-1), billing
 │   • SSO user: <sso-username> (MFA)   permission sets: adaccess, ReadOnlyAccess
 │   • breakglass IAM user (MFA required, can only switch into OrganizationAccountAccessRole)
 │   • <legacy-admin-user> IAM user (admin + billing, console + MFA, no keys): kept by choice, accepted risk
 │   • SCPs on Root: baseline-guardrails, region-lock (us-east-1). NOT applied to management itself
 │   • Org CloudTrail "ticketdesk-org-trail" (all accounts, all regions, integrity validation) ──┐
 │   • Access Analyzer "ticketdesk-org-external-access" (org zone of trust, us-east-1)         │
 │   • Budgets: ticketdesk-monthly-cost ($10; alerts $1/$5/$10 + forecast) + $100 backstop     │
 │                                                                                           │ logs
 ├── OU: Security   ◀── SCP log-archive-protection                                           │
 │     └── ticketdesk-log-archive   <LOG_ARCHIVE_ACCOUNT_ID>   (read-only by default)                    │
 │           └── S3 ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID> ◀──────────────────────────────────┘
 │               (versioned, SSE-S3, 365-day lifecycle, CloudTrail-only write; only break-glass can delete or change rules)
 │
 └── OU: Workloads
       ├── ticketdesk-dev           <DEV_ACCOUNT_ID>   (admin)
       └── ticketdesk-prod          <PROD_ACCOUNT_ID>   (read-only by default, admin when needed)

 Not yet in place: domain · Terraform · anything running · alarms on top of CloudTrail
```

## How a human reaches AWS

```
 laptop ── aws sso login ──▶ Identity Center (password + MFA) ──▶ temporary creds (1h)
                                                                   for ONE account + ONE role
 No long-lived keys for ticketdesk exist anywhere.
 Emergency path: breakglass IAM user (MFA) in management → switch role into a member account
 (docs/runbooks/break-glass-access.md). Root is the last resort.
```

## Target end state for Iteration 1

```
 user ──▶ Route 53 (tickets.lanre.cloud) ──▶ CloudFront (TLS, security headers, WAF in prod)
                                               │ OAC (only CloudFront may read)
                                               ▼
                                           S3 bucket (private)

 git push ──▶ GitHub Actions ── OIDC (no keys) ──▶ deploy role ──▶ S3 sync + CloudFront invalidation
```

## Decisions
- [ADR 0001: multi-account Organization](adr/0001-multi-account-aws-organization.md)
- [ADR 0002: baseline SCP guardrails + region lock](adr/0002-scp-guardrails.md)
- [ADR 0003: organization CloudTrail + log storage](adr/0003-org-cloudtrail-log-storage.md)
- [ADR 0004: Budgets + IAM Access Analyzer](adr/0004-budgets-and-access-analyzer.md)

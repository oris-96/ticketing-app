# Runbook: Accessing AWS (SSO / CLI)

**When to use:** every time you work with the ticketdesk AWS accounts.

## Log in (once per session, ~1h)

```bash
aws sso login --sso-session ticketdesk      # opens browser → password + MFA → Allow
```

One login covers every profile below.

## Profiles

| Profile | Account | ID | Role | Use for |
|---|---|---|---|---|
| `ticketdesk-mgmt` | management (<mgmt-account-name>) | <MGMT_ACCOUNT_ID> | adaccess | Org, SSO, billing, domain. **No workloads.** |
| `ticketdesk-dev` | dev | <DEV_ACCOUNT_ID> | adaccess | Daily building and experiments |
| `ticketdesk-prod-ro` | prod | <PROD_ACCOUNT_ID> | ReadOnlyAccess | **Default for prod**: looking, debugging |
| `ticketdesk-prod-admin` | prod | <PROD_ACCOUNT_ID> | adaccess | Deliberate prod changes only |
| `ticketdesk-logs-ro` | log-archive | <LOG_ARCHIVE_ACCOUNT_ID> | ReadOnlyAccess | Investigating CloudTrail logs |
| `ticketdesk-logs-admin` | log-archive | <LOG_ARCHIVE_ACCOUNT_ID> | adaccess | Setup only |

## Before any change: confirm where you are

```bash
aws sts get-caller-identity --profile ticketdesk-dev
```

Check that **Account** matches the table and that the **Arn** contains `assumed-role/AWSReservedSSO_`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Unable to locate credentials` | You forgot `--profile` (no default exists, on purpose) | Add `--profile ...` or `export AWS_PROFILE=...` |
| `Token has expired` / `SSO session ... expired` | The 1h session ended | `aws sso login --sso-session ticketdesk` |
| `AccessDenied` with a `-ro` profile | Read-only can't change anything (working as intended) | Use the `-admin` profile *if the change is deliberate* |
| `ForbiddenException: No access` on login | Your user isn't assigned to that account/permission set | Identity Center → AWS accounts → assign |
| `aws configure sso` → `Input is not a terminal` | It's interactive and can't run through Claude's `!` | Run it in a normal terminal window |
| SSO is down entirely | Identity Center or regional outage | `docs/runbooks/break-glass-access.md` |

## Where things live
- `~/.aws/config`: profiles and the SSO session (**no secrets**, safe to read)
- `~/.aws/sso/cache/`: temporary tokens (expire on their own)
- `~/.aws/credentials`: permanent keys. **Nothing for ticketdesk should ever be here.**

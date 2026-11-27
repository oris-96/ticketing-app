# Service Control Policies (SCPs)

JSON can't hold comments, so this file explains each policy line by line. Decision record: [ADR 0002](../../../docs/adr/0002-scp-guardrails.md).

**Attached to:** the organization **Root**, which means every member account (log-archive, dev, prod).
**Not affected:** the management account (SCPs never apply there) and AWS service-linked roles.

```
 Root  ◀── baseline-guardrails + region-lock (+ AWS default FullAWSAccess)
  ├── Security  → log-archive
  └── Workloads → dev, prod
```

## How to read an SCP statement

```
 "Effect": "Deny"        → this is a "NO" rule (guardrails are almost always Deny)
 "Action": [...]         → which API calls it blocks
 "NotAction": [...]      → blocks everything EXCEPT these
 "Resource": "*"         → on which things ("*" = everything)
 "Condition": {...}      → only when this is true
```

## `baseline-guardrails.json`

| Sid | Plain English | Why |
|---|---|---|
| `DenyLeavingOrganization` | No account can leave the org | Leaving removes every SCP at once: the ultimate escape |
| `ProtectAuditAndDetection` | No one can stop or delete CloudTrail, AWS Config, GuardDuty or Access Analyzer | An attacker's first move is to switch off the cameras |
| `DenyRootUser` | The root user of member accounts can't do anything | Everyday access goes through SSO; root is a high-value target |
| `DenyLongLivedCredentials` | No IAM users, access keys or console passwords can be created | Locks in Phase 0: permanent keys are the #1 breach cause. Humans use SSO, GitHub uses OIDC |
| `ProtectPlatformAccessRoles` | No one can change or delete the SSO roles or `OrganizationAccountAccessRole`, except that role itself | Stops someone locking us out or giving themselves a back door |

Notes:
- `aws:PrincipalArn` = "who is making the request". `arn:aws:iam::*:root` matches the root user of any account.
- `ArnNotLike` in the last statement is an **exception**: the management account's break-glass role can still repair these roles.
- The CloudTrail statement protects trails created *inside* member accounts. The organization trail (created from management)
  already can't be changed by member accounts. Defense in depth means we block it anyway.

## `region-lock.json`

| Part | Plain English |
|---|---|
| `"Effect": "Deny"` + `"NotAction": [...]` | Block every action **except** the global services listed |
| `"Condition": StringNotEquals aws:RequestedRegion ["us-east-1"]` | …but only when the request targets a region **other than** us-east-1 |

So: anything in us-east-1 → allowed (if IAM allows it). A regional service anywhere else → denied. Global services → never blocked by this rule.

**Why the exemption list matters:** IAM, CloudFront, Route 53, STS, Organizations etc. aren't "in" a region. Without the
`NotAction` list, a region lock to any region other than us-east-1 would break them completely.

## `log-archive-protection.json` (Security OU only, [ADR 0003](../../../docs/adr/0003-org-cloudtrail-log-storage.md))

```
 Security OU ◀── log-archive-protection
  └── log-archive
```

| Part | Plain English |
|---|---|
| `"Action": [s3:DeleteObject, s3:PutLifecycleConfiguration, ...]` | No deleting logs or the bucket, and no changing the rules that protect it (lifecycle, policy, versioning, encryption, public access, ownership) |
| `"Resource": [the org CloudTrail bucket]` | Only that one bucket, so other buckets in log-archive (if any appear later) are unaffected |
| `ArnNotLike ... OrganizationAccountAccessRole` | Break-glass exception, same pattern as `ProtectPlatformAccessRoles` |

Why it's on the Security OU and not the Root: it protects one specific bucket in one account. Attaching it where the
resource lives keeps the Root policies generic. Build steps: [`../cloudtrail/README.md`](../cloudtrail/README.md).

## Drills once attached (from `ticketdesk-dev`)
1. `aws s3api list-buckets --region us-west-2` → is S3 listing global or regional here? Predict, then check the error.
2. `aws ec2 describe-instances --region eu-west-1` → expect `... with an explicit deny in a service control policy`
3. `aws iam create-user --user-name test` → expect explicit deny (compare the wording to the implicit-deny error from the dry-run drill)
4. `aws sts get-caller-identity --region eu-west-1` → should **work** (STS is exempted). Why does that matter?

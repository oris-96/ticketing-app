# ADR 0003: Organization CloudTrail and how its logs are stored

- **Status:** Accepted (2026-11-26). Built and verified by drills 2026-11-27 (trail logging, SCP `<SCP_LOG_ARCHIVE_ID>` on Security OU)
- **Date:** 2026-11-26
- **Primer:** [AWS CloudTrail](../concepts/cloudtrail.md)
- **Related:** [ADR 0001](0001-multi-account-aws-organization.md) (log-archive account), [ADR 0002](0002-scp-guardrails.md) (SCPs; "revisit when we create the log-archive bucket")

## Context
Right now each account only has CloudTrail **event history**: 90 days, per account and region, stored inside the account
being watched. We need one tamper-resistant audit trail for every account (including future ones) before we build anything
worth attacking. The goal of this iteration is also to **keep costs close to zero**, so every protection has to justify its cost.

```
   management account                    log-archive account (<LOG_ARCHIVE_ACCOUNT_ID>)
  ┌────────────────────────┐            ┌──────────────────────────────────────────┐
  │ Organization trail     │            │ S3 bucket (logs)                         │
  │  • all regions         │──────────▶ │  • Block Public Access, versioning       │
  │  • management events   │  delivers  │  • SSE-S3 encryption                     │
  │  • integrity validation│            │  • bucket policy: only CloudTrail writes │
  └────────────────────────┘            │  • lifecycle: delete after 365 days      │
   (the camera)                         │  • NEW SCP: nobody in log-archive can    │
                                        │    delete logs / change the rules        │
                                        └──────────────────────────────────────────┘
                                         (the vault)
```

## Decisions

### 1. Trail: organization trail, all regions, management events only, integrity validation on
- One trail created in management covers every member account automatically, and members can't change it.
- **All regions,** so activity in a region we "don't use" still gets recorded (region-lock blocks most of it, but not the global services).
- **Management events only:** the first copy is free. Data events would be paid, and we have no sensitive data yet.
- **Integrity validation:** free. It *detects* edited or deleted log files.

### 2. Encryption: SSE-S3 (S3-managed keys), not a customer KMS key
| Option | Good | Bad |
|---|---|---|
| **SSE-S3 (chosen)** | Free, no key policy to write, can't break log delivery by mistake | Anyone with `s3:GetObject` on the bucket can read the logs; one lock, not two |
| SSE-KMS (own key) | Second lock: you need bucket *and* key permission. Key use is itself logged. Can "shred" all logs by disabling the key | ~$1/month plus requests; a wrong key policy silently stops log delivery; more to learn right now |

**My reasoning:** cost-saving. **Review:** reasonable at this stage. The bucket being in a separate account is the
main protection, and SSE-KMS mostly adds value once *several teams* have access to log-archive. Note that KMS isn't
expensive here (~$1/month). The stronger argument for waiting is *complexity*: a bad key policy is a classic way to break CloudTrail delivery.

### 3. Object Lock: not now. Protect the bucket with an SCP instead
**My reasoning:** save cost, and the SCP can control it.
**Review:** the SCP part is right, and ADR 0002 already planned a Security-OU rule for this bucket.
The cost part isn't: **Object Lock has no extra fee**, you only pay for storage you'd keep anyway. The real reasons to defer it:
- Compliance mode can't be undone, so a mistake means paying to store files you can't delete.
- Object Lock **can be enabled later** on an existing versioned bucket, so waiting is cheap to reverse.
- The SCP plus a separate account covers our realistic threat (a compromised dev or prod admin).

**New SCP `log-archive-protection`** (attached to the **Security OU**):
- **Deny** on the log bucket: `s3:DeleteObject`, `s3:DeleteObjectVersion`, `s3:DeleteBucket`, `s3:PutLifecycleConfiguration`,
  `s3:PutBucketPolicy`, `s3:DeleteBucketPolicy`, `s3:PutBucketVersioning`, `s3:PutEncryptionConfiguration`,
  `s3:PutBucketPublicAccessBlock`, `s3:PutBucketOwnershipControls`.
- **Exception:** `OrganizationAccountAccessRole` (the break-glass path), the same pattern as `ProtectPlatformAccessRoles` in ADR 0002.
- Order: build and configure the bucket **first**, then attach the SCP (otherwise we'd lock ourselves out of setting it up).
- Lifecycle expiry is carried out by the **S3 service**, not a person, so the SCP doesn't block our own 365-day cleanup.

| Gap of SCP vs Object Lock | Mitigation |
|---|---|
| The management account can detach the SCP | Same as ADR 0002: SSO + MFA, few admins; detaching is itself logged in the trail |
| The exempted break-glass role can delete logs | It needs the breakglass user + MFA; alarm on its use (follow-up) |

### 4. Retention: S3 Standard for 1 year, then delete. No Glacier for now
**My proposal:** keep logs for 1 year, and move older logs to Glacier.

**Review: at our size, Glacier would cost *more* than it saves.**
- Our logs are tiny: roughly tens of MB per month for 4 quiet accounts. A full year in S3 Standard
  (~$0.023/GB-month) costs **cents**.
- CloudTrail writes **many small files** (a new one every few minutes per account/region). Lifecycle transitions are
  charged **per file**, so transition fees would be larger than the storage saved.
- By default S3 lifecycle **won't transition objects smaller than 128 KB**, and most CloudTrail files are smaller than that, so the rule would mostly do nothing.
- Glacier has **minimum storage charges** (90 days Flexible Retrieval, 180 days Deep Archive) and slow, paid retrieval during an incident.

**Decision (accepted the review's recommendation):** S3 Standard for 365 days, then expire. Noncurrent versions expire 90 days after becoming noncurrent
(a 90-day window to notice and recover a deleted log). Add a Glacier rule **when logs reach tens of GB**, which is when the per-file fees are small next to the storage savings.

Lesson: **measure before you optimise.** "Glacier is cheaper" is true per GB, not per file.

## Options considered (whole design)
1. Event history only: free, but 90 days, per account, inside the account being watched. Rejected.
2. A trail in each account: each admin can tamper with their own; easy to forget for new accounts. Rejected.
3. **Organization trail → log-archive bucket (chosen).**
4. CloudTrail Lake: SQL queries and long retention, but far more cost than we need. Revisit for an investigation drill.

## Consequences
- ✅ Every API call in every account (and future ones) is recorded outside the reach of dev and prod admins.
- ✅ Near-zero cost: management events free, tiny S3 storage, no KMS, no transition fees.
- ✅ Edits and deletions can be detected (integrity validation) *and* are blocked for member-account principals (SCP).
- ❌ Logs are deletable by the management account or break-glass role. Detection, not prevention, covers that.
- ❌ One lock on reading logs (S3 permissions only, no KMS key policy).
- ❌ No record of S3 object reads or Lambda invocations (no data events).

## Revisit when
- Real or sensitive data arrives (prod with users) → data events for the sensitive buckets, SSE-KMS.
- More people get access to log-archive → SSE-KMS (second lock).
- A compliance requirement appears → Object Lock (governance first, compliance once retention is certain).
- Log volume reaches tens of GB → Glacier transition.

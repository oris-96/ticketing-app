# Organization CloudTrail: build steps

Decision record: [ADR 0003](../../../docs/adr/0003-org-cloudtrail-log-storage.md). Primer: [CloudTrail](../../../docs/concepts/cloudtrail.md).

These are done with the CLI for now. In Phase 2 we'll `terraform import` all of it.

| Name | Value |
|---|---|
| Bucket | `ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>` (in log-archive; account ID suffix because bucket names are global) |
| Trail | `ticketdesk-org-trail` (in management `<MGMT_ACCOUNT_ID>`, us-east-1) |
| SCP | `log-archive-protection` → attached to the **Security OU** |

```
 Step 1 (log-archive)        Step 2 (management)          Step 3 (management)
 build the vault       ──▶   install the camera     ──▶   lock the vault (SCP)   ──▶  Step 4 drills
 bucket + policy +            org trail, all regions,      only AFTER the bucket
 lifecycle                    validation on                is configured
```

**Why this order:** the trail checks the bucket policy when it's created, so the bucket comes first. The SCP comes last,
because once it's attached even our own admin role in log-archive can't change the bucket's settings.

## Files

### `bucket-policy.json`
| Sid | Plain English |
|---|---|
| `DenyInsecureTransport` | Refuse any request that isn't over HTTPS |
| `AWSCloudTrailAclCheck` | CloudTrail may check the bucket's permissions before writing |
| `AWSCloudTrailWriteManagementAccount` | CloudTrail may write the management account's logs, under `AWSLogs/<MGMT_ACCOUNT_ID>/` |
| `AWSCloudTrailWriteOrganization` | CloudTrail may write every member account's logs, under `AWSLogs/<org-id>/` |

- `aws:SourceArn` = "only when CloudTrail is acting for **our** trail". Without it, *anyone's* trail in any AWS account could
  write into our bucket. That's called the **confused deputy** problem: a trusted service gets tricked into acting for someone else.
- `s3:x-amz-acl: bucket-owner-full-control` = files written must belong to the bucket owner (log-archive), not to CloudTrail.
- No statement grants *people* access. Humans read logs through their IAM roles in log-archive (e.g. `ticketdesk-logs-ro`).

### `lifecycle.json`
| Rule | Plain English |
|---|---|
| `expire-logs-after-1-year` | Delete logs 365 days after delivery. If a log is deleted or overwritten, keep the old copy (noncurrent version) for 90 more days. Clean up half-finished uploads after 7 days |
| `clean-up-leftover-delete-markers` | When every version of a file is gone, remove the empty "delete marker" left behind |

### `../scps/log-archive-protection.json`
Blocks deleting logs or the bucket, and changing its lifecycle, policy, versioning, encryption, public-access block or ownership.
The only exception is `OrganizationAccountAccessRole` (the break-glass path). SCPs never apply to AWS services, so the
S3 service can still carry out our 365-day expiry, and CloudTrail can still write.

---

## Step 0: log in and render the policies with real IDs

The committed files use placeholders (`<MGMT_ACCOUNT_ID>`, `<LOG_ARCHIVE_ACCOUNT_ID>`, `<ORG_ID>`), so account details aren't
published. Real values live in `private/environment.md` (git-ignored). Render to a temp copy; never write real IDs back into the repo.

```bash
aws sso login --sso-session ticketdesk
MGMT=$(aws sts get-caller-identity --profile ticketdesk-mgmt --query Account --output text)
LOGS=$(aws sts get-caller-identity --profile ticketdesk-logs-admin --query Account --output text)
ORG_ID=$(aws organizations describe-organization --profile ticketdesk-mgmt --query 'Organization.Id' --output text)
mkdir -p /tmp/ticketdesk
for f in infra/org/cloudtrail/bucket-policy.json infra/org/scps/log-archive-protection.json; do
  sed -e "s/<MGMT_ACCOUNT_ID>/$MGMT/g" -e "s/<LOG_ARCHIVE_ACCOUNT_ID>/$LOGS/g" -e "s/<ORG_ID>/$ORG_ID/g" $f > /tmp/ticketdesk/$(basename $f)
done
grep -c "<" /tmp/ticketdesk/*.json
```

Expect: `0` for each file (no placeholders left). In the steps below, read the policies from `/tmp/ticketdesk/`, and
replace `<...>` placeholders in commands with the real values. (Phase 2 replaces all of this with Terraform variables.)

## Step 1: build the bucket (log-archive)

```bash
P=ticketdesk-logs-admin
B=ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>
aws sts get-caller-identity --profile $P

aws s3api create-bucket --bucket $B --region us-east-1 --profile $P
aws s3api put-public-access-block --bucket $B --profile $P \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-ownership-controls --bucket $B --profile $P \
  --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'
aws s3api put-bucket-versioning --bucket $B --profile $P --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket $B --profile $P \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-bucket-lifecycle-configuration --bucket $B --profile $P --lifecycle-configuration file://infra/org/cloudtrail/lifecycle.json
aws s3api put-bucket-policy --bucket $B --profile $P --policy file:///tmp/ticketdesk/bucket-policy.json
```

Expect: `aws sts get-caller-identity …` → expect account <LOG_ARCHIVE_ACCOUNT_ID>. Wrong-account check!
Several of these settings are already AWS defaults for new buckets (Block Public Access, BucketOwnerEnforced, SSE-S3).
We set them explicitly anyway: **don't rely on defaults you can't see**, since defaults change and the commands document intent.

## Step 2: create the organization trail (management)

```bash
M=ticketdesk-mgmt
aws sts get-caller-identity --profile $M

aws organizations enable-aws-service-access --service-principal cloudtrail.amazonaws.com --profile $M

aws cloudtrail create-trail --profile $M --region us-east-1 \
  --name ticketdesk-org-trail \
  --s3-bucket-name ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID> \
  --is-organization-trail --is-multi-region-trail \
  --include-global-service-events --enable-log-file-validation

aws cloudtrail start-logging --name ticketdesk-org-trail --profile $M --region us-east-1
aws cloudtrail get-trail-status --name ticketdesk-org-trail --profile $M --region us-east-1
```

Expect: `aws sts get-caller-identity …` → expect <MGMT_ACCOUNT_ID> · Let CloudTrail work across the org ("trusted access") · `aws cloudtrail start-logging …` → a new trail is NOT logging until you start it · `aws cloudtrail get-trail-status …` → expect "IsLogging": true

Wait ~15 minutes, then check that logs arrive for **both** prefixes:
```bash
aws s3 ls s3://ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>/AWSLogs/ --recursive --profile ticketdesk-logs-ro | head
```

## Step 3: lock the vault (SCP on the Security OU)

```bash
M=ticketdesk-mgmt
ROOT_ID=$(aws organizations list-roots --profile $M --query 'Roots[0].Id' --output text)
SEC_OU=$(aws organizations list-organizational-units-for-parent --parent-id $ROOT_ID --profile $M \
  --query "OrganizationalUnits[?Name=='Security'].Id" --output text)
echo $SEC_OU

POLICY_ID=$(aws organizations create-policy --profile $M --type SERVICE_CONTROL_POLICY \
  --name log-archive-protection --description "Protect the org CloudTrail bucket (ADR 0003)" \
  --content file:///tmp/ticketdesk/log-archive-protection.json --query 'Policy.PolicySummary.Id' --output text)
aws organizations attach-policy --policy-id $POLICY_ID --target-id $SEC_OU --profile $M
aws organizations list-policies-for-target --target-id $SEC_OU --filter SERVICE_CONTROL_POLICY --profile $M
```

Expect: `echo $SEC_OU …` → expect ou-xxxx-xxxxxxxx

## Step 4: drills (write your prediction first: allowed / implicit deny / explicit SCP deny, and which policy)

| # | Command | Profile |
|---|---|---|
| 1 | `aws cloudtrail stop-logging --name arn:aws:cloudtrail:us-east-1:<MGMT_ACCOUNT_ID>:trail/ticketdesk-org-trail` | `ticketdesk-dev` |
| 2 | The sneaky attack: try to set a 1-day expiry. `aws s3api put-bucket-lifecycle-configuration --bucket ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID> --lifecycle-configuration '{"Rules":[{"ID":"x","Status":"Enabled","Filter":{},"Expiration":{"Days":1}}]}'` | `ticketdesk-logs-admin` |
| 3 | Delete a real log file: `aws s3 rm s3://ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>/<a key from the ls above>` | `ticketdesk-logs-admin` |
| 4 | Read a log file: `aws s3 cp s3://ticketdesk-org-cloudtrail-<LOG_ARCHIVE_ACCOUNT_ID>/<key> - \| gunzip \| head -c 600` | `ticketdesk-logs-ro` |
| 5 | Check the tamper seals: `aws cloudtrail validate-logs --trail-arn arn:aws:cloudtrail:us-east-1:<MGMT_ACCOUNT_ID>:trail/ticketdesk-org-trail --account-id <account to check> --start-time <after logging started>` | `ticketdesk-logs-ro`. Org trails **require `--account-id`**: logs are validated one account at a time |
| 6 | After ~15 min: find drill #1's **denied** `StopLogging` attempt in the logs. Who, from where, which error? | `ticketdesk-logs-ro` |

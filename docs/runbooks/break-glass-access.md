# Runbook: Break-glass access (when SSO is unavailable)

> Break-glass = an emergency-only way in, like the fire exit or the glass box around a fire alarm. You hope never to use it,
> you test it once in a while, and every use is loud and reviewed.

**When to use:** IAM Identity Center is down (for example a us-east-1 outage), misconfigured, or you're locked out, **and** something
urgent needs fixing. Not for convenience.

> ⚠️ **Correction (2026-11-21):** an earlier version said "log in as management root, then Switch role into the member account".
> **That doesn't work: the root user can't assume roles.** Found during a checkpoint question. Kept here as a lesson.

## Option A (primary): break-glass IAM user in the management account
_Status: **to be created** (see follow-ups in the learning log)._

```
 management account (<MGMT_ACCOUNT_ID>)
 └── IAM user "breakglass": console password + MFA, NO access keys,
        │                    can only assume OrganizationAccountAccessRole
        │  Switch role
        ▼
 dev / prod / log-archive → OrganizationAccountAccessRole (admin)
```

1. Go to https://console.aws.amazon.com → **IAM user** → account `<MGMT_ACCOUNT_ID>`, user `breakglass`, password from the password manager.
2. Approve MFA.
3. Top-right menu → **Switch role** → account ID of the target (see `aws-access-sso.md`) → role `OrganizationAccountAccessRole`.
4. Do the **minimum** needed. Don't create access keys (the SCP blocks it in member accounts anyway).
5. Switch back and sign out.

## Option B (last resort): member account root
Use only if Option A fails. Member root is blocked by the `DenyRootUser` SCP, so:
1. Log in as **management root** (root email + password + MFA).
2. Organizations → Policies → detach `baseline-guardrails` from the **one** affected account only.
3. Member account root: "Forgot password" → reset link goes to that account's root email address → log in.
4. Fix the problem.
5. **Re-attach the SCP immediately.** Confirm it's attached.

## Fixing SSO itself
Identity Center lives in the management account: log in as **management root** (or `breakglass`, if it has Identity Center
permissions) and repair the configuration there. No role switching needed.

## Afterwards (always)
- [ ] Write down why break-glass was used, what was done, and when (learning log or postmortem)
- [ ] Review CloudTrail for `breakglass`/root activity in the affected accounts
- [ ] Confirm SSO works again, and SCPs are attached as expected
- [ ] Rotate the `breakglass` password

## Prerequisites (test every few months)
- [ ] `breakglass` login + MFA works, and switching into dev works
- [ ] The login alarm fired and the email arrived during the test
- [ ] Root MFA device works and is backed up
- [ ] You can access the Gmail inbox that owns each account
- [ ] No root or `breakglass` access keys exist

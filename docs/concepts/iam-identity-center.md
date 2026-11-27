# IAM Identity Center (SSO) vs IAM users with access keys

> **If you remember one thing:** access keys are a **permanent house key** that works until someone
> changes the locks. SSO gives you a **hotel key card** that stops working after a few hours.

## The analogy

| Real world | AWS |
|---|---|
| A metal house key you copy and carry around forever | **IAM user access key** (`AKIA...`): valid until you delete it |
| A hotel front desk that checks your ID | **IAM Identity Center**: you log in with password + MFA |
| A key card for room 304 only, expiring at checkout | **Temporary credentials** for one account + one role, valid ~1–12 hours |
| "Guest" vs "housekeeping" vs "manager" card types | **Permission sets** (ReadOnly, AdministratorAccess) |

If someone steals a house key, they get in until you notice and change the locks. If they steal a key card, it
probably expired already.

## The picture

```
  BEFORE (what you have today)

   your laptop                                   AWS account
  ┌─────────────────────────┐                 ┌──────────────┐
  │ ~/.aws/credentials      │  permanent key  │              │
  │ aws_access_key_id=AKIA..│ ──────────────▶ │  everything  │
  │ (sits on disk forever)  │                 │              │
  └─────────────────────────┘                 └──────────────┘
     risk: leaked in a git commit, backup, screenshot or malware → full access until noticed


  AFTER (what we're building)

   your laptop              Identity Center              AWS accounts
  ┌──────────────┐  1. login ┌───────────────┐ 2. temp creds  ┌────────────┐
  │ aws sso login│ ────────▶ │ password + MFA│ ─────────────▶ │ dev   (Admin)  │
  │              │  (browser)│ "who are you, │   for ONE      │ prod  (ReadOnly)│
  │ no keys on   │           │  what can you │   account+role │ mgmt  (Admin)  │
  │ disk         │           │  access?"     │   expires ~8h  │ ...        │
  └──────────────┘           └───────────────┘                └────────────┘
```

**How to read it:** you prove who you are once in the browser (with MFA). Identity Center then hands the CLI
short-lived credentials for **one account in one role**. Nothing permanent is stored on your laptop.

## Why we're doing this
- It removes the #1 cause of AWS breaches: leaked long-lived access keys.
- One login for every account in the Organization (management, dev, prod, log-archive).
- You can be admin in dev but read-only in prod, which is how real teams work.
- CloudTrail shows *you* (your SSO username) behind every action, not a shared IAM user.

## Alternatives & tradeoffs

| Option | Good | Bad |
|---|---|---|
| **IAM users + access keys** | Simple, works everywhere | Permanent secrets, manual rotation, one user per account |
| **IAM users + MFA + assume-role** | Short-lived role sessions | Still a permanent base key; clunky CLI setup |
| **Identity Center (our choice)** | No permanent keys, one login for all accounts, central permissions | A bit more setup; a few old tools don't support SSO |
| **External IdP (Okta, Entra ID, Google) → Identity Center** | Company-wide joiner/leaver control | Overkill for one person; this is what enterprises do |

## When access keys are still OK
- Almost never for humans now. For **machines** outside AWS, prefer OIDC (GitHub Actions, Phase 4) or IAM Roles
  Anywhere. If a key is truly unavoidable: scope it tight, rotate it, and alert on use.

## Security angle
- Check **"Last used"** on every access key before deleting it, so you know what will break.
- Safe removal pattern: **deactivate → wait a few days → delete.** Deactivated keys can be re-enabled if something breaks.
- GitHub scans public repos for `AKIA...` keys, and attackers do too, within minutes.

## Interview questions
1. Why are long-lived access keys risky, and what replaces them for humans? For CI/CD?
2. What's a permission set and how does it relate to an IAM role?
3. How would you safely remove an access key that might be in use?

## Teach-back
**2-minute version:** "I stopped carrying a permanent key to my AWS account. Now I log in at a front desk with
my password and phone, and get a key card that only opens the rooms I'm allowed in and expires the same day."

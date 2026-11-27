# AWS Organizations, accounts & SCPs

> **If you remember one thing:** an AWS account is a *wall*, not a folder. Putting dev and prod in
> separate accounts means a mistake (or an attacker) in one can't reach the other by default.

## The analogy

Think of a company that owns several **buildings**.

| Real world | AWS |
|---|---|
| The holding company / head office | **Management account** (owns the Organization, pays the bills) |
| Each separate building with its own locks | **Member account** (dev, prod, log-archive) |
| Groups of buildings ("all factories", "all offices") | **Organizational Units (OUs)** |
| Company-wide rules posted in every building: "no smoking, no one goes to the roof" | **Service Control Policies (SCPs)** |
| The security guard's sealed logbook stored off-site | **Org CloudTrail → log-archive account** |
| One staff ID badge that opens the buildings you're allowed into | **IAM Identity Center (SSO)** |

Key insight: **even the manager of a building can't break the company-wide rules.** An SCP denies
something even if the account's admin has `AdministratorAccess`. That's what makes it a *guardrail*
and not just a permission.

## How it actually works

### The picture

```
                  ┌──────────────────────────────────────┐
                  │        MANAGEMENT ACCOUNT            │
                  │        ("head office")               │
                  │  • owns the Organization             │
                  │  • pays all the bills                │
                  │  • SSO logins (Identity Center)      │
                  │  • owns the domain name              │
                  │  • runs NO apps                      │
                  └──────────────────┬───────────────────┘
                                     │
               ┌─────────────────────┴─────────────────────┐
               │                                           │
   ┌───────────▼────────────┐              ┌───────────────▼───────────────┐
   │   OU: Security         │              │   OU: Workloads               │
   │   (group of accounts)  │              │   (group of accounts)         │
   │                        │              │                               │
   │  ┌──────────────────┐  │              │  ┌───────────┐  ┌───────────┐ │
   │  │  log-archive     │  │              │  │   dev     │  │   prod    │ │
   │  │  stores the      │  │              │  │ test site │  │ real site │ │
   │  │  CloudTrail logs │  │              │  └───────────┘  └───────────┘ │
   │  └──────────────────┘  │              │                               │
   └────────────────────────┘              └───────────────────────────────┘
        ▲ SCP rules apply here                   ▲ SCP rules apply here
```

**How to read it, top to bottom:**
1. **At the top: the management account.** That's your current account. It's the "head office": it creates the other accounts and pays for them, but no app runs there.
2. **Middle: two OUs**, which are just *folders of accounts*. We group accounts so one set of rules can be attached to the whole folder at once.
3. **Bottom: the actual accounts.** `log-archive` only stores audit logs. `dev` is where we test. `prod` is the real website.
4. **The ▲ arrows** show where the company-wide rules (SCPs) attach. Every account inside that OU must follow them, even its admins.

<details>
<summary>Same diagram in Mermaid format (renders as a picture on GitHub / VS Code preview)</summary>

```mermaid
flowchart TD
    M[Management account<br/>Org, billing, SSO, domain] --> S[OU: Security]
    M --> W[OU: Workloads]
    S --> L[log-archive<br/>CloudTrail logs]
    W --> D[dev]
    W --> P[prod]
    SCP[[SCPs attached to OUs]] -.limits.-> S
    SCP -.limits.-> W
```

</details>

When someone in `dev` makes an API call, AWS evaluates permissions roughly like this:

1. **Is it explicitly denied anywhere?** (SCP, IAM policy, resource policy) → **Denied.** Explicit deny always wins.
2. **Does the SCP allow it?** If the SCP doesn't allow it → **Denied.**
3. **Does the person's IAM policy allow it?** If not → **Denied.**
4. Otherwise → **Allowed.**

So an SCP is a **ceiling**: it never *grants* anything, it only limits the maximum anyone in the
account can do.

## Why we're doing this for a static website

It looks like overkill for a frontend, and for a weekend project it would be. We're doing it because:

- **Blast radius.** A leaked dev credential can't touch prod.
- **Clean billing.** You can see exactly what dev and prod each cost.
- **Every later iteration reuses it.** EC2, EKS and the AI layer all land in these same accounts.
- **It's how real companies run AWS.** Interviewers expect you to know it (AWS calls it a "landing zone").

## Alternatives & tradeoffs

| Option | Good | Bad | Who uses it |
|---|---|---|---|
| **Single account, everything in it** | Simplest, fastest | No isolation. One bad IAM policy exposes everything. Messy billing. | Hobby projects, early startups |
| **Single account, dev/prod separated by tags/naming** | Still simple | Tags aren't security boundaries. IAM gets complicated fast. | Teams that haven't hit pain yet |
| **Multiple accounts + Organizations (our choice)** | Hard isolation, SCP guardrails, central logging and billing | More setup, cross-account roles to learn | Most mid-to-large companies |
| **AWS Control Tower** | Automates all of the above with best-practice defaults | Hides what's happening (bad for learning), opinionated, harder to unwind | Enterprises wanting speed |

**Why not Control Tower?** We'll build the pieces by hand so you understand what Control Tower
does. You can adopt it later and know what it's automating.

## When you would NOT do this

- A throwaway prototype you'll delete next week.
- When the org already has a platform team that gives you an account (then you work *inside* their setup).

## Security angle

- **The root user** is the one identity that SCPs **don't** restrict in the management account. Lock it with MFA and never use it day to day.
- **Long-lived access keys** (IAM user keys) are the #1 cause of AWS breaches: leaked in GitHub repos, laptops or CI logs. We replace them with SSO (for you) and OIDC (for GitHub).
- **CloudTrail in a separate account** means an attacker who compromises prod can't delete the evidence.
- **Common SCPs:** deny leaving the org, deny disabling CloudTrail, restrict regions, deny root actions in member accounts.
- **What SCPs can't do:** they don't affect the management account, and they don't affect service-linked roles.

## Why a region lock? (in plain words)

> **Remember:** "We lock the regions we don't use, so attackers can't hide there, mistakes can't happen there,
> and we never have to watch places we don't live."

**Analogy:** your house has about 30 rooms (AWS regions), but you only live in one (us-east-1). You lock the other 29 doors.

1. **Attackers hide in rooms you never visit.** With stolen access, a classic move is crypto-mining servers in a far-away
   region you never look at. You find out from the bill. With the lock, those launches fail.
2. **Your cameras only point at one room.** Alarms, dashboards and GuardDuty watch us-east-1. Anything elsewhere is invisible.
3. **Forgotten things cost money.** It's easy to create something with the console accidentally switched to another region and forget it.
4. **Rules about where data lives.** Companies often must keep data in certain countries (e.g. GDPR). A region lock enforces it.

**Tradeoff:** adding a second region later (e.g. for disaster recovery) means unlocking it first in `region-lock.json`. That's deliberate:
a new region should be a conscious decision, not an accident.

**Watch out:** global services (IAM, CloudFront, Route 53, STS) aren't "in" a region, so they're exempted. Otherwise the lock breaks them.

## Interview questions you should be able to answer after Phase 0

1. What's the difference between an SCP and an IAM policy?
2. If an IAM policy allows `s3:*` but the SCP doesn't allow S3, what happens?
3. Why shouldn't you run workloads in the management account?
4. Why send CloudTrail logs to a separate account?
5. Why use IAM Identity Center instead of IAM users?

## Teach-back

**2-minute version (non-technical friend):**
"Instead of putting everything in one AWS account, I split it into separate 'buildings': one for
testing, one for the real site, and one that just keeps the security logs. The head office posts
rules every building has to follow, even the building managers. So if someone breaks into the
test building, they can't get into the real one, and they can't erase the security camera footage."

**5-minute version (junior engineer):**
Walk through the table and the mermaid diagram, then the 4-step permission evaluation. Finish with
"explicit deny always wins, and SCPs are a ceiling, not a grant."

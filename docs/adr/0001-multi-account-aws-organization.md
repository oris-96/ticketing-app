# ADR 0001: Use a multi-account AWS Organization

- **Status:** Accepted
- **Date:** 2026-11-20
- **Primer:** [AWS Organizations & SCPs](../concepts/aws-organizations-and-scps.md)

## Context
Ticket desk will run in AWS through several iterations (static site, EC2, containers, serverless,
EKS, AI). Today there is one AWS account, used through the root user or an IAM user. We need dev
and prod separated, auditable logs, and cost visibility, and we need a setup that later iterations
can build on.

## Options considered
1. Single account, everything together.
2. Single account, separated by naming and tags.
3. AWS Organization with management, log-archive, dev and prod accounts, built by hand.
4. AWS Control Tower landing zone.

## Decision
**Option 3: AWS Organization with management, log-archive, dev and prod accounts, built by hand.**

 - I am going for option 3 , not because one and two doesn't serve the purpose but considering the learning outcome , production standard , security , separation of concerns , proper logging , reduction in blast radius , the upfront effort is worth it and the setup can also be reused as the project grows and having a central place to manage the accounts would make us have a prod level workflow 

### Why not the others
- **Option 1 (single account):** no isolation. One leaked credential or bad IAM policy exposes both dev and prod.
- **Option 2 (single account + tags/naming):** tags and naming aren't security boundaries. Anyone with broad IAM permissions in the account can still reach both environments.
- **Option 4 (Control Tower):** it gives the same end result, but it automates and hides the pieces we
  want to learn, and it's opinionated and harder to unwind. We may adopt it later, once we know what it does under the hood.

## Consequences
- ✅ A compromised or broken dev account can't affect prod. Clean per-environment billing.
  CloudTrail logs are protected from tampering.
- ✅ Every later iteration reuses the accounts, SCPs and SSO.
- ❌ More upfront setup. Cross-account access (assume-role) has to be learned. Accounts take up to
  90 days to fully close.
- ❌ Slightly more cost (one Route 53 zone per environment, about $0.50/mo each).

## Revisit when
- We add many more accounts or teams, at which point Control Tower or Account Factory becomes worth it.

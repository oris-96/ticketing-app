# IAM Access Analyzer (external access)

> **If you remember one thing:** Access Analyzer is the **"who outside the family has a key?"** check. It reads every
> resource policy and tells you which ones let someone **outside your organization** in.

## The analogy

| Real world | AWS |
|---|---|
| Your family (everyone in the household) | Your **zone of trust**: for an organization analyzer, every account in `<ORG_ID>` |
| A spare key given to a neighbour, a cleaner, or left under the mat for anyone | A resource policy granting access to **another AWS account**, a **federated identity**, or **the public** (`"Principal": "*"`) |
| A locksmith who walks round the house and lists every key that opens a door from outside the family | **Access Analyzer** reads policies with automated logic (maths-based proofs, not guesses) and creates a **finding** for each outside path |
| Writing "the cleaner has a key, on purpose" in the house notebook | **Archiving** a finding (or an archive rule) when access is intended |

## What it checks
Resource policies and trust policies on: **S3 buckets**, **IAM roles** (who can assume them), KMS keys, Lambda functions,
SQS queues, Secrets Manager secrets, SNS topics, EBS/RDS snapshots, ECR repositories, and more.

It does **not** answer "what can my own users do?". That's IAM policy review (and the paid *unused access* analyzer).

## Why we're doing it
- **Mistakes, not hackers, cause most cloud data leaks.** A typo in a bucket policy or a role trust policy is enough.
- Phase 3 adds a CloudFront bucket and Phase 4 adds a **GitHub OIDC role**. A trust condition that's too loose on that role
  lets *anyone's* GitHub repo deploy into our account. Access Analyzer flags that kind of thing.
- It's **free** (the external-access analyzer). The baseline SCP already blocks `access-analyzer:DeleteAnalyzer` in member accounts.

## Alternatives & tradeoffs

| Option | Good | Bad |
|---|---|---|
| **Org analyzer (external access), our choice** | Free, all accounts, finds outside access continuously | Only external access; one region per analyzer |
| Account-level analyzers in each account | Each team sees its own findings | Must remember for new accounts; "outside the account" creates noise for normal cross-account access within our org |
| Unused-access analyzer | Finds unused roles, keys, permissions (least privilege) | Paid per IAM role/user per month. Revisit when there are many roles |
| Manually reading policies | No setup | Doesn't scale; humans miss conditions. The analyzer *proves* reachability |
| AWS Security Hub / Config rules | Broader checks (encryption, logging…) | Cost and setup; a later iteration |

## When you would NOT do this
Almost never skip it: it's free. The one design choice is **where** it lives (see ADR 0004). Large orgs put it in a
dedicated security-tooling account via **delegated administrator** rather than in management.

## Security angle
- An **IAM role trust policy** is the most dangerous kind of "spare key": whoever can assume the role gets all its permissions.
- `"Principal": "*"` without a strong `Condition` is the classic red flag.
- Findings are **evidence of intent** only after you review them. Archive with a reason, never just to clear the list.

## Interview questions
1. What is the "zone of trust" and how does it change between an account analyzer and an organization analyzer?
2. Name three resource types Access Analyzer checks. Why is an IAM role trust policy especially important?
3. What's the difference between the external-access and unused-access analyzers? Which is free?
4. A finding shows a bucket shared with another AWS account on purpose. What do you do with it?
5. Why might you put the analyzer in a security account instead of management?

## Teach-back
**2-minute version:** "I hired a locksmith who checks every lock in every one of my AWS accounts and lists any key held by
someone outside the family: another company's account, or the whole internet. When a key is meant to be there, I write down why.
When it isn't, I change the lock."

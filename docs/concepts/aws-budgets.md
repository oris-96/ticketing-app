# AWS Budgets

> **If you remember one thing:** a budget is a **smoke alarm for your bill**. It doesn't stop the fire (spending). It
> makes sure you hear about it early.

## The analogy

| Real world | AWS |
|---|---|
| A low-balance alert from your bank | A **cost budget** with an **ACTUAL** threshold: "spend has passed X" |
| "At this rate you'll be overdrawn by Friday" | A **FORECASTED** threshold: AWS predicts the month will exceed the limit |
| One household account that pays everyone's bills | **Consolidated billing**: the management account pays for all member accounts, so one budget there sees everyone |
| A smoke alarm | A budget alert: it warns, it doesn't spray water |
| A sprinkler | **Budget actions** (apply an SCP / stop instances when a threshold is hit) or our region-lock SCP |

## Important limits
- **Alerts are not caps.** AWS keeps billing past the limit. Budgets only email you (or trigger an action).
- **Billing data lags** by several hours (sometimes up to a day). A leaked key mining crypto can spend a lot before the first alert.
  That's why *preventive* controls (no access keys, region-lock) matter more than the alarm.
- First **2 budgets are free**, then a small daily fee per budget.

## Why we're doing it
- The most common "first AWS mistake" stories are surprise bills: a forgotten NAT gateway, a big instance left running, a leaked key.
- A **sudden cost spike is also a security signal.** Attackers who steal credentials often launch compute for crypto-mining.
  For a $0 account, any alert is worth reading.

## Alternatives & tradeoffs

| Option | Good | Bad |
|---|---|---|
| **Budgets with email alerts (our choice)** | Free (2 budgets), simple, covers the whole org | Warns only, data lags |
| Budget actions (auto-apply a deny SCP) | Actually stops spending | Can break things automatically; needs an IAM role; overkill now |
| Cost Anomaly Detection | ML spots unusual patterns per service | Needs some spending history to be useful; noisy on a $0 account |
| Billing alarm in CloudWatch | Classic approach | us-east-1 only, older, fewer features than Budgets |
| Nothing | — | You find out on the invoice |

## Security angle
- Spending is a **detection signal**: unexpected EC2/GPU spend usually means compromised credentials.
- Who can **change or delete** a budget? Anyone with `budgets:*` in management. Keep management admins few (same lesson as SCPs and CloudTrail).

## Interview questions
1. Does an AWS budget stop spending when the limit is reached? What would?
2. ACTUAL vs FORECASTED thresholds: when does each fire, and why have both?
3. Why does a budget in the management account cover the whole organization?
4. Why is a cost alert also a security control? Why isn't it enough on its own?

## Teach-back
**2-minute version:** "I put a smoke alarm on my AWS bill. It emails me when spending passes $1, $5 and $10 in a month,
or when AWS predicts I'll pass $10. It can't stop the spending, so the real protection is not leaving doors open, but it means
I'll hear about a problem in hours, not at the end of the month."

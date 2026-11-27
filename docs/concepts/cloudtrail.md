# AWS CloudTrail (and the organization trail)

> **If you remember one thing:** CloudTrail is the **security camera** for your AWS accounts. It records every
> action. It's only useful if the footage is stored somewhere the burglar can't reach.

## The analogy

| Real world | AWS |
|---|---|
| A security camera recording everyone who enters, what they touch, and when | **CloudTrail** records every API call: who, what, when, from where, and whether it worked |
| The camera's own screen that only shows the last few days | **Event history**: free, 90 days, per account and region. Not tamper-proof, not long-term |
| A recorder sending footage to a locked vault in another building | A **trail** delivering log files to an **S3 bucket** (ours lives in log-archive) |
| One camera system covering every building in the company | An **organization trail**: one trail, all accounts, including future ones |
| A tamper-evident seal on each tape | **Log file integrity validat ion**: hourly digest files with signed hashes, which prove nothing was edited or deleted |
| A vault that won't let anyone destroy tapes before a date | **S3 Object Lock**: "write once, read many" (WORM) |

## What CloudTrail records

```
 Every API call (console click, CLI command, Terraform, SDK) becomes an event like:

  {
    "eventTime":   "2026-11-21T14:02:11Z",
    "eventSource": "iam.amazonaws.com",
    "eventName":   "CreateUser",                          ← what
    "userIdentity": { "arn": ".../AWSReservedSSO_adaccess_.../<sso-username>" },   ← who
    "sourceIPAddress": "203.0.113.10",                    ← from where
    "awsRegion":   "us-east-1",
    "errorCode":   "AccessDenied",                        ← did it work?
    "errorMessage": "... explicit deny in a service control policy ..."
  }
```

Your `iam create-user` drill earlier is in CloudTrail right now, as a **denied** event. Denied attempts are often the most interesting
events: they show someone trying things they shouldn't.

| Event type | Examples | Cost |
|---|---|---|
| **Management events** (control plane) | Create/delete/change resources, logins, role switches | **First copy free** |
| **Data events** (data plane) | Reading an S3 object, invoking a Lambda | Paid per event, can get expensive |
| **Insights events** | "Unusual spike in API calls" | Paid |

We'll start with management events only.

## The picture: where our trail will go 

```
   management account                    log-archive account (<LOG_ARCHIVE_ACCOUNT_ID>)
  ┌────────────────────────┐            ┌──────────────────────────────────────┐
  │ Organization trail     │            │ S3 bucket: org CloudTrail logs       │
  │ (created here once)    │            │  • Block Public Access               │           
  └──────────┬─────────────┘            │  • versioning (keeps old copies)     │                
             │ applies to all           │  • bucket policy: only the           │                                       
             ▼                          │    CloudTrail service may write,     │                                      
   ┌───────────┬──────────┬──────────┐  │    and only for OUR trail            │
   │ mgmt      │ dev      │ prod     │──▶  • integrity validation digests      │
   │ log-arch  │ (future accounts)   │  │  • (decision) Object Lock? KMS?      │ 
   └───────────┴──────────┴──────────┘  └──────────────────────────────────────┘
     every API call in every account          one place to investigate everything
```

**How to read it:** we create the trail **once**, in management. AWS applies it automatically to every account, including ones
created later. All logs land in a bucket **in log-archive**. Prod admins can't reach that bucket, and our SCP already stops anyone
from switching off the trail.

## Why we're doing this
- **Investigation:** "who deleted this?", "who logged in at 3am?", "what did that leaked credential do?" All answered here.
- **Detection:** later we'll raise alarms on specific events (e.g. a `breakglass` login, root usage).
- **Accountability:** with SSO, every event shows *your* name, not a shared user.
- **Compliance:** almost every security standard (SOC 2, ISO 27001, PCI) requires tamper-resistant audit logs.

## Alternatives & tradeoffs

| Option | Good | Bad |
|---|---|---|
| **Event history only** (default) | Free, nothing to set up | 90 days only, per account/region, an attacker with admin can act and you can't keep the evidence |
| **A trail in each account** | Simple per account | Each account's admin could tamper with their own trail; easy to forget for new accounts |
| **Organization trail → log-archive (our choice)** | One setup covers every account (including future ones); separation of duties; members can't modify it | Cross-account bucket policy to learn |
| **CloudTrail Lake** | Query events with SQL, long retention | Noticeably more expensive; overkill for now |
| **Send to a SIEM** (Splunk, Datadog, Security Lake) | Correlate with other logs, rich alerting | Cost, setup; that's a later iteration |

## When you would NOT do this
- Honestly, almost never skip it. Even a hobby account should keep some trail. What changes with size is *how much* (data events, Lake, SIEM).

## Security angle: how attackers go after logs
1. `StopLogging` / `DeleteTrail` / `UpdateTrail` → **blocked by our SCP** in member accounts.
2. `PutEventSelectors` to quietly stop recording certain events → **blocked by our SCP**.
3. **Delete the log files or the bucket** → the bucket is in log-archive, which a prod attacker can't reach. Versioning and Object Lock add more protection.
4. **The sneaky one:** add a **lifecycle rule** that expires logs after 1 day. Nothing gets "deleted" by a person, the logs just vanish.
   Defense: restrict who can change the bucket's lifecycle and policy, and use Object Lock.
5. **Edit a log file** to remove their tracks → **integrity validation** detects it (the hashes won't match).

Real-world: in most cloud breach investigations, the first question is "what do the CloudTrail logs show?" Companies that had no
trail, or let the attacker delete it, often can't even say what was taken.

## Interview questions
1. What's the difference between CloudTrail event history and a trail?
2. Management events vs data events: which are free, and when would you pay for data events?
3. Why put the trail's bucket in a separate account? What can a member account do to an organization trail?
4. Name three ways an attacker might try to hide their actions from CloudTrail, and the defense for each.
5. What does log file integrity validation prove?

## Teach-back
**2-minute version:** "I installed security cameras in every one of my AWS accounts with one switch. The footage goes to a vault
in a separate building that the people I'm watching can't enter. The tapes carry tamper seals, so if anyone edits the footage, I'll know."

1. event history basically keeps the history of events for about 90 days , whilst trail is the logs of event which is then shipped to s3 log-archive can be stored beyond 90 days
2. management event logins, CRUD events , sso - first copy is free , data events like invoking lambda - paid per event 
3. member account cant tamper with the organization trail , if in the same account there are chances it can be tampered with so we want to keep our evidences in the mgmnt acct
4. deletetrail, puttrail , stoplogging - they can try to alter the trails but the scp guradrails block this , puteventselector - they may try to change the events but the scp also blocks it , edit log files but the integrity validation would show the hashes dont match , changing the lifecycle rules on objects {we can ensure only a certain ppl can make the change to the lifecycle rule and enable object lock} 
5. proves the integrity of the files by ensuring the hashes are not tampered with 
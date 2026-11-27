# Budgets and Access Analyzer: build notes

Decision record: [ADR 0004](../../../docs/adr/0004-budgets-and-access-analyzer.md). Built 2026-11-27 from the CLI
(profile `ticketdesk-mgmt`, account `<MGMT_ACCOUNT_ID>`, us-east-1). To be imported into Terraform in Phase 2.

| Resource | Name / ID |
|---|---|
| Budget (new) | `ticketdesk-monthly-cost`: $10/month; alerts ACTUAL 10% / 50% / 100%, FORECASTED 100% → management account email |
| Budget (pre-existing, kept) | `My Monthly Cost Budget`: $100/month; alerts ACTUAL 85% / 100%, FORECASTED 100% |
| Trusted access | `access-analyzer.amazonaws.com` (alongside `cloudtrail` and `sso`) |
| Analyzer | `arn:aws:access-analyzer:us-east-1:<MGMT_ACCOUNT_ID>:analyzer/ticketdesk-org-external-access` (type `ORGANIZATION`) |

## Commands used

Budget alerts are a JSON list (one entry per threshold). The file was generated, used, and deleted, because it contains the email address.
```bash
aws budgets create-budget --account-id <MGMT_ACCOUNT_ID> --profile ticketdesk-mgmt --region us-east-1 \
  --budget '{"BudgetName":"ticketdesk-monthly-cost","BudgetLimit":{"Amount":"10","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --notifications-with-subscribers file://notifs.json
```
`notifs.json` shape, one block per threshold (10, 50, 100 ACTUAL and 100 FORECASTED):
```json
[{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":10,"ThresholdType":"PERCENTAGE"},
  "Subscribers":[{"SubscriptionType":"EMAIL","Address":"<management account email>"}]}]
```

Access Analyzer:
```bash
aws organizations enable-aws-service-access --service-principal access-analyzer.amazonaws.com --profile ticketdesk-mgmt
aws accessanalyzer create-analyzer --analyzer-name ticketdesk-org-external-access --type ORGANIZATION \
  --profile ticketdesk-mgmt --region us-east-1
```

## Archive rule: `intended-sso-role-federation`
Filter: [`archive-rule-sso-roles.json`](archive-rule-sso-roles.json). Every condition must match (AND):

| Key | Match | Why |
|---|---|---|
| `resourceType` | `AWS::IAM::Role` | Only roles |
| `resource` | contains `:role/aws-reserved/sso.amazonaws.com/` | Only IAM Identity Center can create roles on this path, so a hand-made role can't sneak in |
| `principal.Federated` | contains `:saml-provider/AWSSSO_` | Trusted by the SSO SAML provider (one per account) |
| `isPublic` | `false` | Anything public is never auto-archived |

```bash
aws accessanalyzer create-archive-rule --analyzer-name ticketdesk-org-external-access --rule-name intended-sso-role-federation \
  --filter file://infra/org/budgets-and-analyzer/archive-rule-sso-roles.json --profile ticketdesk-mgmt --region us-east-1
aws accessanalyzer apply-archive-rule --rule-name intended-sso-role-federation --profile ticketdesk-mgmt --region us-east-1 \
  --analyzer-arn arn:aws:access-analyzer:us-east-1:<MGMT_ACCOUNT_ID>:analyzer/ticketdesk-org-external-access
```
Result: 6 findings archived, 0 active. New permission sets or accounts are covered automatically.

## Everyday checks
```bash
# Any findings? (empty = nothing shared outside the org)
aws accessanalyzer list-findings --profile ticketdesk-mgmt --region us-east-1 \
  --analyzer-arn arn:aws:access-analyzer:us-east-1:<MGMT_ACCOUNT_ID>:analyzer/ticketdesk-org-external-access \
  --query 'findings[?status==`ACTIVE`].[resourceType,resource,resourceOwnerAccount]' --output table

# Spend so far this month (change the dates)
aws ce get-cost-and-usage --profile ticketdesk-mgmt --region us-east-1 \
  --time-period Start=2026-11-01,End=2026-11-30 --granularity MONTHLY --metrics UnblendedCost
```

## Gotcha hit during the build
`R="--profile x --region y"; aws ... $R` fails in **zsh** (`Unknown options: --profile x --region y`), because zsh doesn't split
an unquoted variable into separate words like bash does. Write the options out, or use an array: `R=(--profile x --region y); aws ... $R`.

Second gotcha: `list-findings-v2` doesn't exist in AWS CLI 2.10.1 (`Invalid choice`). Old CLIs lack newer commands, which is
one more reason to upgrade. `list-findings` works on both.

The first scan of an organization analyzer stays in `CREATING` for a while (it has to enumerate every account). It was still
creating after 12+ minutes. That's normal, not an error.

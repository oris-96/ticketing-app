# Glossary

Plain-English definitions. Added to as each new term comes up.

| Term | Stands for | Plain English |
|---|---|---|
| ADR | Architecture Decision Record | A short note explaining *why* we chose something, and what we gave up |
| IaC | Infrastructure as Code | Describing cloud resources in files (Terraform) instead of clicking in the console |
| OU | Organizational Unit | A group of AWS accounts that share the same rules |
| SCP | Service Control Policy | A company-wide "you can never do this" rule applied to accounts |
| SSO | Single Sign-On | One login that gets you into many accounts (AWS IAM Identity Center) |
| MFA | Multi-Factor Authentication | Password + something you have (phone app / security key) |
| Access key | — | A permanent username/password pair for the AWS API (`AKIA...`). Dangerous if leaked |
| Permission set | — | A template of permissions (e.g. ReadOnly) that Identity Center turns into a role in each account |
| Explicit deny | — | A rule that says "no". It beats any "allow", anywhere |
| Separation of duties | — | The people who run a system aren't the ones who can change its audit records |
| CloudTrail | — | AWS's audit log: who called which API, when, from where |

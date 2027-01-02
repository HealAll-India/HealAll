# HealAll AWS infrastructure

CloudFormation stack provisioning S3 storage + IAM identities for HealAll.

## What this creates

| Resource                              | Purpose                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `healall-media-prod` bucket           | Public-read, signed-write. Profile photos + post attachments.                |
| `healall-identity-ephemeral-prod`     | Private. 30-day lifecycle expiry. Identity documents (Aadhaar).              |
| `healall-app-prod` IAM user           | Long-lived access key the backend uses to mint presigned URLs.               |
| `healall-deploy-prod` IAM role        | OIDC-trusted role GitHub Actions assumes to update this stack.               |
| GitHub OIDC provider                  | Trust anchor so CI can assume `healall-deploy-prod` without long-lived keys. |

Region: `ap-south-1` (Mumbai).

## One-time bootstrap (an admin runs this, locally)

Sign in to the AWS CLI as an IAM admin, [not as the root user](https://docs.aws.amazon.com/IAM/latest/UserGuide/root-user-best-practices.html). Check the account with `aws sts get-caller-identity`, then run this from the repository root:

```bash
./infra/aws/cloudformation/deploy.sh
```

That deploys the stack. At the end it prints the outputs table — keep this open.

## Wire up the credentials

The API needs no access key. On Lambda it uses its own role (see `infra/aws/api/README.md`).

**GitHub → repo Settings → Secrets and variables → Actions → Variables tab → New repository variable**, so CI can update this stack:

- Name: `AWS_DEPLOY_ROLE_ARN`
- Value: the `DeployRoleArn` stack output (`arn:aws:iam::<account>:role/healall-deploy-prod`)

Use a **Variable**, not a Secret — the role ARN isn't secret and Variables are easier to reference.

Only the weekly clean-up of leftover files (`.github/workflows/orphan-sweep.yml`) still signs in as `healall-app-prod`, with an access key in the GitHub secrets `S3_ACCESS_KEY` and `S3_SECRET_KEY`. If the clean-up is off, delete the user's keys in the IAM console.

## How CI keeps it in sync

`.github/workflows/aws-infra.yml` runs when `healall-media.yml` changes on `main`. Without the variable above it fails, and the change is **not** live until someone runs `deploy.sh`. It uses OIDC to assume `healall-deploy-prod` (no AWS keys stored in GitHub) and runs `cloudformation deploy`.

To trigger manually: GitHub → Actions → `aws-infra` → Run workflow.

The CI role can change bucket settings only. It has no IAM write access and cannot read or write objects, so a merged PR can never widen its own permissions or read identity documents. A change to an IAM resource in this stack (the app user's policy, the deploy role, the OIDC provider) fails in CI by design: an admin applies it with `deploy.sh` using their own credentials, then merges the PR, and the CI run becomes a no-op.

## Updating the stack

Edit `healall-media.yml`, open a PR, merge to `main`. CI deploys the change; check that its run is green. For local iteration:

```bash
ENVIRONMENT=dev ./infra/aws/cloudformation/deploy.sh
```

Creates a parallel `healall-media-dev` stack with `*-dev` buckets, so you can experiment without touching prod.

## Tearing down (don't)

The buckets have `DeletionPolicy: Retain` so even `aws cloudformation delete-stack` won't remove uploaded files. To fully drop the stack:

1. Empty the buckets (`aws s3 rm s3://healall-media-prod --recursive`).
2. Delete the buckets manually in the console.
3. `aws cloudformation delete-stack --stack-name healall-media-prod`.

Then re-deploy from scratch.

#!/usr/bin/env bash
#
# One-time AWS setup for deploying the HealAll API from GitHub Actions.
# Run it once, signed in as an admin of the HealAll AWS account. The easiest
# place is AWS CloudShell in the Mumbai region (ap-south-1), which is already
# signed in and has git and the AWS CLI:
#
#   git clone https://github.com/HealAll-India/HealAll.git
#   cd HealAll && ./infra/aws/bootstrap/bootstrap.sh you@example.com
#
# It creates (see healall-api-bootstrap.yml): the GitHub OIDC provider if the
# account has none, the IAM role healall-gha-api-deploy, the ECR repository
# healall-api (or adopts the existing one), the API secret and runtime policy,
# and a monthly budget alarm unless the account-wide hard stop already has one.
# Free apart from ECR storage and the secret ($0.40 a month).
# It deploys nothing that serves traffic. Safe to run again to update.
set -euo pipefail

EMAIL="${1:-}"
BUDGET_USD="${2:-5}"
REGION="${AWS_REGION:-ap-south-1}"
STACK_NAME="healall-bootstrap-api"
HERE="$(cd "$(dirname "$0")" && pwd)"

[ -n "${EMAIL}" ] || { echo "Usage: $0 <email for budget alarms> [monthly budget in USD, default 5]" >&2; exit 1; }

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "==> AWS account ${ACCOUNT}, region ${REGION}"

# Reuse the GitHub OIDC provider if one exists: an account can hold only one
# per URL, and the media stack may have created it. If this stack made it, leave
# the ARN empty: naming it would make the stack drop the provider on a re-run.
PROVIDER_ARN="$(aws iam list-open-id-connect-providers \
  --query "OpenIDConnectProviderList[?ends_with(Arn, '/token.actions.githubusercontent.com')].Arn | [0]" \
  --output text)"
[ "${PROVIDER_ARN}" = "None" ] && PROVIDER_ARN=""
if aws cloudformation describe-stack-resource --region "${REGION}" --stack-name "${STACK_NAME}" \
     --logical-resource-id GitHubOidcProvider \
     --query "StackResourceDetail.ResourceStatus" --output text 2>/dev/null | grep -qv '^DELETE_COMPLETE$'; then
  PROVIDER_ARN=""
  echo "==> GitHub OIDC provider is managed by this stack"
elif [ -n "${PROVIDER_ARN}" ]; then
  echo "==> Reusing OIDC provider ${PROVIDER_ARN}"
else
  echo "==> No GitHub OIDC provider yet, the stack will create one"
fi

# The ECR repository healall-api may already exist outside this stack (it was
# made by hand once and holds the current image). Adopt it rather than fail:
# the stack then skips creating it and the settings are applied below.
CREATE_ECR="true"
if aws cloudformation describe-stack-resource --region "${REGION}" --stack-name "${STACK_NAME}" \
     --logical-resource-id ApiRepository >/dev/null 2>&1; then
  echo "==> ECR repository healall-api is managed by this stack"
elif aws ecr describe-repositories --region "${REGION}" --repository-names healall-api >/dev/null 2>&1; then
  echo "==> Reusing the existing ECR repository healall-api"
  CREATE_ECR="false"
fi

# If the account already has its account-wide hard stop budget, don't add a
# second budget that sends the same alarms.
CREATE_BUDGET="true"
if aws budgets describe-budget --account-id "${ACCOUNT}" --budget-name account-hard-stop >/dev/null 2>&1; then
  echo "==> Account-wide hard stop budget found, skipping the healall-monthly budget"
  CREATE_BUDGET="false"
fi

aws cloudformation deploy --region "${REGION}" --stack-name "${STACK_NAME}" \
  --template-file "${HERE}/healall-api-bootstrap.yml" \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset \
  --parameter-overrides \
    "ExistingOidcProviderArn=${PROVIDER_ARN}" \
    "BudgetEmail=${EMAIL}" \
    "MonthlyBudgetUsd=${BUDGET_USD}" \
    "CreateEcrRepository=${CREATE_ECR}" \
    "CreateBudget=${CREATE_BUDGET}"

if [ "${CREATE_ECR}" = "false" ]; then
  echo "==> Applying scan-on-push, keep-last-5 and Lambda pull policy to healall-api"
  aws ecr put-image-scanning-configuration --region "${REGION}" --repository-name healall-api \
    --image-scanning-configuration scanOnPush=true >/dev/null
  aws ecr put-lifecycle-policy --region "${REGION}" --repository-name healall-api \
    --lifecycle-policy-text '{"rules":[{"rulePriority":1,"description":"Keep the last 5 images","selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":5},"action":{"type":"expire"}}]}' >/dev/null
  aws ecr set-repository-policy --region "${REGION}" --repository-name healall-api \
    --policy-text "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"LambdaPull\",\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"lambda.amazonaws.com\"},\"Action\":[\"ecr:BatchGetImage\",\"ecr:GetDownloadUrlForLayer\"],\"Condition\":{\"StringLike\":{\"aws:sourceArn\":\"arn:aws:lambda:${REGION}:${ACCOUNT}:function:healall-api-*\"}}}]}" >/dev/null
fi

ROLE_ARN="$(aws cloudformation describe-stacks --region "${REGION}" --stack-name "${STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='DeployRoleArn'].OutputValue" --output text)"

echo
echo "Done. In GitHub, HealAll-India/HealAll > Settings > Secrets and variables > Actions:"
echo "  Variables tab:  AWS_API_DEPLOY_ROLE_ARN = ${ROLE_ARN}"
echo "  Secrets tab:    nothing needed; the API's secrets go in Secrets Manager (infra/aws/bootstrap/README.md)"
echo "Every merge to main that touches the API then deploys it. To pause that, set the variable API_DEPLOY_ENABLED to false."

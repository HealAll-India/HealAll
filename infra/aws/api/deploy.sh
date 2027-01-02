#!/usr/bin/env bash
#
# Deploy the HealAll API to AWS Lambda (healall-api.yml). Run it again to ship
# a new version: it builds the image, runs migrations, then updates the stack.
#
# Prerequisites:
#   * AWS CLI v2 signed in to the HealAll account (`aws sts get-caller-identity`).
#   * Docker with buildx running.
#   * First run: cp infra/aws/api/.env.example infra/aws/api/.env.prod, fill it in,
#     then ./infra/aws/api/put-secrets.sh. The function reads its secrets from
#     Parameter Store; this script only needs DATABASE_URL and the two app keys
#     to run migrations.
#
# Usage:
#   ./infra/aws/api/deploy.sh                     # build, push, migrate, deploy
#   SKIP_MIGRATIONS=1 ./infra/aws/api/deploy.sh   # schema unchanged
#   API_ZIP=standby ./infra/aws/api/deploy.sh     # also keep the zip copy, whose code the Lambda console shows
#   API_ZIP=live ./infra/aws/api/deploy.sh        # and send visitors to it (README.md)
set -euo pipefail

ENVIRONMENT="${ENVIRONMENT:-prod}"
REGION="${AWS_REGION:-ap-south-1}"
DOMAIN="${API_DOMAIN:-api.healallindia.com}"
STACK_NAME="healall-api-${ENVIRONMENT}"
REPO_NAME="healall-api"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "${HERE}/../../.." && pwd)"
ENV_FILE="${ENV_FILE:-${HERE}/.env.${ENVIRONMENT}}"

# Locally, settings come from .env.<env>. In GitHub Actions (CI=true) they come
# from repository secrets already in the environment.
if [ -f "${ENV_FILE}" ]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
elif [ "${CI:-}" != "true" ]; then
  echo "Missing ${ENV_FILE}: copy .env.example to it and fill it in." >&2
  exit 1
fi
for name in APP_SECRET_KEY JWT_SECRET_KEY DATABASE_URL; do
  [ -n "${!name:-}" ] || { echo "${name} is empty in ${ENV_FILE}" >&2; exit 1; }
done

ZIP_MODE="${API_ZIP:-none}"
case "${ZIP_MODE}" in
  none|standby|live) ;;
  *) echo "API_ZIP must be none, standby or live, not '${ZIP_MODE}'." >&2; exit 1 ;;
esac

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "==> AWS account ${ACCOUNT}, region ${REGION}, stack ${STACK_NAME}"

# The function reads its secrets from this entry at start-up and has no other
# copy, so stop before changing anything if it can't be read. This only asks for
# the version number, which section 4 passes to the stack.
PARAMETER="/healall-api-${ENVIRONMENT}/app"
SECRETS_VERSION="$(aws ssm get-parameter --region "${REGION}" --name "${PARAMETER}" \
  --with-decryption --query Parameter.Version --output text)" \
  || { echo "Could not read ${PARAMETER} in Parameter Store. Fill it with put-secrets.sh first." >&2; exit 1; }

# 1. Image -------------------------------------------------------------------
REGISTRY="${ACCOUNT}.dkr.ecr.${REGION}.amazonaws.com"
if ! aws ecr describe-repositories --region "${REGION}" --repository-names "${REPO_NAME}" >/dev/null 2>&1; then
  echo "==> Creating ECR repository ${REPO_NAME}"
  aws ecr create-repository --region "${REGION}" --repository-name "${REPO_NAME}" \
    --image-scanning-configuration scanOnPush=true >/dev/null
  aws ecr put-lifecycle-policy --region "${REGION}" --repository-name "${REPO_NAME}" \
    --lifecycle-policy-text '{"rules":[{"rulePriority":1,"description":"Keep the last 5 images","selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":5},"action":{"type":"expire"}}]}' >/dev/null
fi
TAG="$(git -C "${ROOT}" rev-parse --short HEAD)"
git -C "${ROOT}" diff --quiet HEAD -- backend || TAG="${TAG}-dirty-$(date +%s)"
IMAGE="${REGISTRY}/${REPO_NAME}:${TAG}"
echo "==> Building and pushing ${IMAGE}"
aws ecr get-login-password --region "${REGION}" | docker login --username AWS --password-stdin "${REGISTRY}" >/dev/null
# --provenance=false: Lambda rejects the multi-manifest index buildx adds otherwise.
docker buildx build --platform linux/amd64 --provenance=false \
  -f "${ROOT}/backend/Dockerfile.lambda" -t "${IMAGE}" --push "${ROOT}/backend"

# The zip copy: its two files go to the bucket from the bootstrap stack. The
# layer's name comes from what goes into it, so it is uploaded, and replaced in
# Lambda, only when that changes.
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT
if [ "${ZIP_MODE}" != "none" ]; then
  BUCKET="healall-api-${ENVIRONMENT}-packages-${ACCOUNT}"
  DEPLOY_ID="$(date -u +%Y%m%dT%H%M%S)x${TAG//[^A-Za-z0-9]/}"
  CODE_KEY="code/${DEPLOY_ID}.zip"
  LAYER_KEY="layer/$(cd "${ROOT}/backend" && cat requirements.txt Dockerfile.lambda-zip lambda/start.sh \
    | git hash-object --stdin).zip"
  echo "==> Building the zip copy ${DEPLOY_ID}"
  "${HERE}/zip-package.sh" "${WORK}"
  aws s3 cp --region "${REGION}" --only-show-errors "${WORK}/code.zip" "s3://${BUCKET}/${CODE_KEY}"
  aws s3api head-object --region "${REGION}" --bucket "${BUCKET}" --key "${LAYER_KEY}" >/dev/null 2>&1 \
    || aws s3 cp --region "${REGION}" --only-show-errors "${WORK}/layer.zip" "s3://${BUCKET}/${LAYER_KEY}"
fi

# 2. Migrations: once per deploy, never on a Lambda cold start ----------------
if [ "${SKIP_MIGRATIONS:-0}" != "1" ]; then
  echo "==> Running migrations"
  if [ "${ZIP_MODE}" = "none" ]; then
    docker run --rm --platform linux/amd64 -e DATABASE_URL -e APP_SECRET_KEY -e JWT_SECRET_KEY \
      "${IMAGE}" alembic upgrade head
  else
    # From the zip's own packages, so this keeps working once the image is gone.
    docker buildx build --platform linux/amd64 --target migrate --load -t healall-api-migrate \
      -f "${ROOT}/backend/Dockerfile.lambda-zip" "${ROOT}/backend"
    docker run --rm --platform linux/amd64 -e DATABASE_URL -e APP_SECRET_KEY -e JWT_SECRET_KEY healall-api-migrate
  fi
fi

# 3. TLS certificate for the custom domain ------------------------------------
CERT_ARN="$(aws acm list-certificates --region "${REGION}" \
  --certificate-statuses ISSUED PENDING_VALIDATION \
  --query "CertificateSummaryList[?DomainName=='${DOMAIN}'].CertificateArn | [0]" --output text)"
if [ -z "${CERT_ARN}" ] || [ "${CERT_ARN}" = "None" ]; then
  echo "==> Requesting a certificate for ${DOMAIN}"
  CERT_ARN="$(aws acm request-certificate --region "${REGION}" --domain-name "${DOMAIN}" \
    --validation-method DNS --query CertificateArn --output text)"
  sleep 10
fi
if [ "$(aws acm describe-certificate --region "${REGION}" --certificate-arn "${CERT_ARN}" \
  --query Certificate.Status --output text)" != "ISSUED" ]; then
  echo
  echo "==> Add this CNAME in Cloudflare (DNS only, grey cloud). Waiting for it to validate..."
  aws acm describe-certificate --region "${REGION}" --certificate-arn "${CERT_ARN}" \
    --query 'Certificate.DomainValidationOptions[0].ResourceRecord.[Name,Value]' --output table
  if [ "${CI:-}" = "true" ]; then
    echo "::error::Certificate for ${DOMAIN} is not validated yet. Add the CNAME above in Cloudflare (DNS only), then re-run this workflow."
    exit 1
  fi
  aws acm wait certificate-validated --region "${REGION}" --certificate-arn "${CERT_ARN}"
fi

# 4. Stack --------------------------------------------------------------------
echo "==> Deploying ${STACK_NAME}"
# `cloudformation deploy` keeps the stack's current value for any parameter
# left out here, so log retention (7 days), memory and the request limit (50 a
# second, 100 at once) are always set: a new default in the template alone would
# never reach the live stack. The optional settings are passed only when they
# have a value. An unset GitHub secret then keeps what the stack already has
# (for example the Google client id) instead of blanking it.
PARAMS=(
  "Environment=${ENVIRONMENT}"
  "ImageUri=${IMAGE}"
  "ApiDomainName=${DOMAIN}"
  "CertificateArn=${CERT_ARN}"
  "LogRetentionDays=${LOG_RETENTION_DAYS:-7}"
  "KeepAliveMinutes=5"
  "MemorySize=${MEMORY_SIZE:-1769}"
  "ThrottleRate=${THROTTLE_RATE:-50}"
  "ThrottleBurst=${THROTTLE_BURST:-100}"
  "SecretsVersion=${SECRETS_VERSION}"
  "AiTriageEnabled=${AI_TRIAGE_ENABLED:-false}"
  "IdVerificationEnabled=${ID_VERIFICATION_ENABLED:-false}"
  "ZipMode=${ZIP_MODE}"
)
TEMPLATE="${HERE}/healall-api.yml"
if [ "${ZIP_MODE}" != "none" ]; then
  PARAMS+=("PackagesBucket=${BUCKET}" "CodeKey=${CODE_KEY}" "LayerKey=${LAYER_KEY}" "DeployId=${DEPLOY_ID}")
  # A new name makes CloudFormation publish a new locked version of the code.
  sed "s/ZipVersionPlaceholder/ZipVersion${DEPLOY_ID}/g" "${TEMPLATE}" > "${WORK}/healall-api.yml"
  TEMPLATE="${WORK}/healall-api.yml"
fi
add_param() {  # add_param <ParameterKey> <value>
  if [ -n "$2" ]; then PARAMS+=("$1=$2"); fi
}
add_param Msg91TemplateIdOtp "${MSG91_TEMPLATE_ID_OTP:-}"
add_param GoogleClientId "${GOOGLE_CLIENT_ID:-}"
add_param AllowedOriginRegex "${APP_ALLOWED_ORIGIN_REGEX:-}"
add_param VapidPublicKey "${VAPID_PUBLIC_KEY:-}"
aws cloudformation deploy --region "${REGION}" --stack-name "${STACK_NAME}" \
  --template-file "${TEMPLATE}" --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset --parameter-overrides "${PARAMS[@]}"

# 5. Smoke test ---------------------------------------------------------------
output() {
  aws cloudformation describe-stacks --region "${REGION}" --stack-name "${STACK_NAME}" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
TARGET="$(output DnsTarget)"
if [ "${ZIP_MODE}" != "none" ]; then
  # Asks the zip copy itself, so a standby that can't start fails the deploy
  # before anyone is sent to it.
  echo "==> /health from the zip copy"
  python3 -c '
import json, os, sys
event = json.load(open(sys.argv[1]))
if os.environ.get("ORIGIN_VERIFY_SECRET"):
    event["headers"]["x-origin-verify"] = os.environ["ORIGIN_VERIFY_SECRET"]
json.dump(event, open(sys.argv[2], "w"))
' "${HERE}/health-event.json" "${WORK}/health-event.json"
  aws lambda invoke --region "${REGION}" --function-name "healall-api-${ENVIRONMENT}-zip" --qualifier live \
    --cli-binary-format raw-in-base64-out --payload "file://${WORK}/health-event.json" "${WORK}/health.json" >/dev/null
  python3 -c '
import json, sys
answer = json.load(open(sys.argv[1]))
print(answer.get("body") or answer)
sys.exit(answer.get("statusCode") != 200)
' "${WORK}/health.json"
fi
# The default execute-api URL is off, so test the custom domain on its AWS
# hostname: --connect-to keeps the TLS name api.healallindia.com but skips
# DNS, which may still point somewhere else before the cut-over.
HEALTH_HEADERS=()
if [ -n "${ORIGIN_VERIFY_SECRET:-}" ]; then
  HEALTH_HEADERS=(-H "X-Origin-Verify: ${ORIGIN_VERIFY_SECRET}")
fi
echo "==> https://${DOMAIN}/health via ${TARGET} (the first call includes a cold start)"
curl -fsS --max-time 30 --connect-to "${DOMAIN}:443:${TARGET}:443" \
  "${HEALTH_HEADERS[@]+"${HEALTH_HEADERS[@]}"}" "https://${DOMAIN}/health"
echo
echo
echo "Done. In Cloudflare, point the 'api' record at:"
echo "    CNAME api -> ${TARGET}   (proxied is fine)"
echo "and keep SSL/TLS on Full or Full (strict), never Flexible."

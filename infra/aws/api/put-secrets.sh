#!/usr/bin/env bash
#
# Put the API's secrets from .env.<env> into one encrypted Parameter Store
# entry, /healall-api-<env>/app, replacing what is there. The Lambda function
# reads it at start-up. Run it by hand, with an admin
# login, whenever a secret changes; CI never writes it.
#
# Usage:
#   ./infra/aws/api/put-secrets.sh
# Instances already running keep the old values until they are recycled;
# run deploy.sh afterwards to start fresh ones straight away.
set -euo pipefail

ENVIRONMENT="${ENVIRONMENT:-prod}"
REGION="${AWS_REGION:-ap-south-1}"
PARAMETER="/healall-api-${ENVIRONMENT}/app"
HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${ENV_FILE:-${HERE}/.env.${ENVIRONMENT}}"

[ -f "${ENV_FILE}" ] || { echo "Missing ${ENV_FILE}: copy .env.example to it and fill it in." >&2; exit 1; }
unset GITHUB_TOKEN  # only ever from the file: shells often hold a personal one
set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

REQUIRED=(APP_SECRET_KEY JWT_SECRET_KEY DATABASE_URL REDIS_URL RESEND_API_KEY)
OPTIONAL=(MSG91_API_KEY SENTRY_DSN GROQ_API_KEY GEMINI_API_KEY VAPID_PRIVATE_KEY METRICS_TOKEN ORIGIN_VERIFY_SECRET TURNSTILE_SECRET_KEY REVIEW_LOGIN_EMAIL REVIEW_LOGIN_CODE
  GITHUB_TOKEN ISSUE_REPORT_EMAIL_TO
  WHATSAPP_SIGN_IN_ENABLED WHATSAPP_SIGN_IN_PUBLIC WHATSAPP_NUMBER WHATSAPP_PHONE_NUMBER_ID WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN)
for name in "${REQUIRED[@]}"; do
  [ -n "${!name:-}" ] || { echo "${name} is empty in ${ENV_FILE}" >&2; exit 1; }
done

# The free Standard tier holds up to 4 KB, which is plenty for these.
# Build the JSON in Python so quotes and & in values are escaped properly, and
# pass it on stdin so it never shows in the process list.
export SECRET_NAMES="${REQUIRED[*]} ${OPTIONAL[*]}"
python3 -c '
import json, os
names = os.environ["SECRET_NAMES"].split()
print(json.dumps({n: os.environ[n] for n in names if os.environ.get(n)}))
' | aws ssm put-parameter --region "${REGION}" --name "${PARAMETER}" --type SecureString \
      --tier Standard --overwrite --value file:///dev/stdin --query Version --output text >/dev/null

echo "==> Updated ${PARAMETER} in ${REGION}"

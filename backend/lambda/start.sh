#!/bin/sh
# How the zip package starts the API on Lambda. The function setting
# AWS_LAMBDA_EXEC_WRAPPER points here, so Lambda runs this in place of its own
# handler loop. From there it works as in the container image: uvicorn serves
# the app, and the Lambda Web Adapter next to it turns each invocation into an
# HTTP request.
cd "${LAMBDA_TASK_ROOT:-/var/task}" || exit 1
# Only our locked packages: Lambda's own PYTHONPATH adds its older boto3.
export PYTHONPATH=/opt/python PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
exec python3.12 -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8080}"

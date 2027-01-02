# HealAll API on AWS Lambda

`api.healallindia.com` runs as one Lambda function behind an API Gateway HTTP
API. Nothing runs while nobody uses the app: it scales to zero and wakes on
the next request.

```
Cloudflare (DNS + proxy) -> API Gateway HTTP API (custom domain, TLS via ACM)
  -> Lambda (container image: backend/Dockerfile.lambda + Lambda Web Adapter)
  -> Neon Postgres, Upstash Redis, S3 (unchanged)
```

## Deploy

Normally GitHub Actions does this on every merge to `main` (`.github/workflows/api-deploy.yml`,
no AWS keys; one-time setup in `infra/aws/bootstrap/README.md`). To deploy by hand instead:

```bash
cp infra/aws/api/.env.example infra/aws/api/.env.prod   # once; fill it in, never commit it
./infra/aws/api/put-secrets.sh                          # when a secret changes
./infra/aws/api/deploy.sh
```

`deploy.sh` builds and pushes the image to ECR, runs `alembic upgrade head`
from that image, requests the ACM certificate (first run: it prints a CNAME to
add in Cloudflare and waits), deploys `healall-api.yml`, and calls `/health`.
Run it again to ship a new version. First run only: point the Cloudflare `api`
record at the `DnsTarget` it prints, with SSL/TLS on Full or Full (strict).

## Reading the code in the Lambda console

The console's editor opens zip packages only, and Lambda can't change a
container function into a zip one. So there can be a second copy of the API,
the function `healall-api-prod-zip`, built from the same commit by the same
deploy. The repository variable `API_ZIP` decides:

| `API_ZIP` | What a deploy does |
|---|---|
| `none` (or unset) | The container only, as always. |
| `standby` | Also updates the zip copy and checks its `/health`. Visitors still get the container. |
| `live` | Visitors get the zip copy. The container stays up to date beside it, as the way back. |

To read the code: Lambda > Functions > `healall-api-prod-zip` > Code.

**Edits there never reach visitors.** They get the alias `live`, which points
at a locked version that only a deploy moves. Pressing Deploy in the editor
changes the unlocked copy (`$LATEST`), and the next deploy overwrites it. Change the
API on GitHub.

Our code is the function's own files (`code.zip`, about 1 MB unpacked; the
editor stops at 50 MB). The Python packages, the Lambda Web Adapter and the
start script are a layer (`layer.zip`), which the editor doesn't show. Both
together may not pass 250 MB unpacked. `zip-package.sh` checks these limits,
and that nothing but our code is in there: whoever may open the function can
read it. Secrets stay in Parameter Store.

### Switching, and going back

1. Run `infra/aws/bootstrap/bootstrap.sh` again with an admin login. It adds a
   private bucket for the zips and lets the deploy role manage this one extra function.
2. Set the repository variable `API_ZIP` to `standby` and run `api-deploy`.
   Compare start-up times (`Init Duration` in the two log groups) before going on.
3. If "Concurrent executions" is reserved on `healall-api-prod`, reserve the
   same on `healall-api-prod-zip`. Alarms on the function need the new name too.
4. Set `API_ZIP` to `live` and run `api-deploy`. Only the address API Gateway
   calls changes, so there is no gap. The first requests may wait for a cold start.

To go back, set `API_ZIP` to `standby` and run `api-deploy`. To undo one bad
deploy of the zip copy at once, point the alias at the version before it:

```bash
aws lambda list-versions-by-function --region ap-south-1 --function-name healall-api-prod-zip \
  --query 'Versions[].[Version,Description]' --output text
aws lambda update-alias --region ap-south-1 --function-name healall-api-prod-zip \
  --name live --function-version <version>
```

## Secrets and AWS access

The function's secrets are one JSON object in an encrypted Parameter Store
entry, `/healall-api-prod/app`, which the app reads once per cold start
(`APP_SECRETS_PARAMETER`). They are not stack parameters or Lambda environment
variables, so anyone who can only view the function cannot read them. S3
access comes from the function's role (policy `healall-api-prod-runtime` in
the bootstrap stack), so there is no long-lived S3 key. Once this is live,
delete the `healall-app-prod` user's access key.

## Only through Cloudflare

The default `*.execute-api.amazonaws.com` URL is switched off
(`DisableExecuteApiEndpoint`), so only `api.healallindia.com` answers. The
custom domain still has an AWS hostname (`DnsTarget`) that anyone who learns
it could call with the right TLS name, skipping Cloudflare. To close that:

1. Pick a long random string.
2. In Cloudflare, add a Transform Rule (Rules > Transform Rules > Modify
   Request Header) for hostname `api.healallindia.com` that sets
   `X-Origin-Verify` to that string.
3. Add `ORIGIN_VERIFY_SECRET` with the same string to `.env.prod`, run
   `put-secrets.sh`, and add it as a GitHub secret for the deploy smoke test.

From then on the API answers 403 to requests without the header.

## Cost

At HealAll's traffic this is close to free: Lambda's always-free monthly
allowance (1M requests, 400,000 GB-seconds) covers it, API Gateway HTTP APIs
cost about $1 per million requests, and ECR keeps the last 5 images (a few
cents). Switching off the default URL, the header check and the Parameter
Store entry are free. There is no hourly charge.

Keep the 5 images. `deploy.sh` pushes the new image before it migrates, so
with a smaller number a few failed deploys in a row would delete the image the
live function runs on.

### Moving the secrets from Secrets Manager

The old secret `healall-api-prod/app` costs $0.40 a month. With an admin login:

1. Run `bootstrap.sh` again **from this change's branch**, not from `main`: it
   lets the function and the deploy read the new entry. From `main` it changes
   nothing and still says "Done".
2. In the AWS console, create the Parameter Store entry `/healall-api-prod/app`
   (tier Standard, type SecureString, the default key) with the old secret's
   current JSON as its value. Or fill `.env.prod` and run `put-secrets.sh`.
   Do this right before step 3: a secret changed in the old place after the
   copy, such as a new database password, would be lost.
3. Merge and let `api-deploy` run. It stops before touching the function if it
   can't read the new entry. Then check `/health` and sign in once with an
   emailed code.
4. From then on, change secrets only in the new entry, and re-run `api-deploy`
   so running instances pick them up.
5. Once the API is healthy on it for a few days, remove the old secret.

To go back before step 5, first copy the new entry's current JSON into the old
secret, then revert the change. After step 5, fix it forward instead.

## Things that differ from a long-running server

- **Cold starts.** The first request after a quiet spell waits a few seconds
  while Lambda starts the container. Later requests are fast.
- **No work after the response.** Lambda freezes the process once a response
  is returned, so OTP and welcome emails use `app.core.after_response`, which
  sends them before responding when it runs on Lambda.
- **Migrations run in `deploy.sh`,** not at start-up, so cold starts don't race
  each other on the schema.
- **Rate limits are shared.** slowapi keeps its counts in Redis, so they hold
  however many instances Lambda runs. While Redis is down, each instance counts
  on its own.
- **Requests at once.** Two limits apply, and the lower one decides. API
  Gateway takes 50 requests a second and 100 in the same instant
  (`THROTTLE_RATE` and `THROTTLE_BURST` in `deploy.sh`) and answers 429 past
  that. Lambda runs one copy per request in progress, up to the account's
  "Concurrent executions" quota (10 until AWS raises it), and past that API
  Gateway answers with a server error. So 50 in one second needs a higher quota
  too.
- **Limits.** API Gateway times out at 30 s and accepts 10 MB request bodies.
  Media uploads go straight to S3 with presigned URLs, so neither matters.

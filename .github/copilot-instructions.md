# GitHub Copilot — HealAll Project Instructions

These instructions apply to Copilot Chat, code completions, and PR review for `HealAll-India/HealAll`.
Hard rules are non-overridable. Non-hard guidance may be overridden only when explicitly requested in chat.

---

## Project context

**HealAll** — mutual-aid platform, India-first: website, Android wrapper (`android/`), native iPhone app (`ios/`).
`CLAUDE.md` in the repo root has the full rules. Where the two differ, it wins.

- **Production**: healallindia.com (frontend, Vercel) · api.healallindia.com (backend, AWS Lambda) · Neon PostgreSQL · Upstash Redis · S3
- **Backend**: Python 3.12 + FastAPI + SQLAlchemy async + PostgreSQL + Redis + S3 (MinIO locally)
- **Frontend**: Next.js 16 (App Router) + TypeScript + plain CSS in `globals.css` + Zustand
- **Tests**: pytest-asyncio with `asyncio_mode = "auto"`; tests hit real DB (`healall_test`), no mocks

---

## Hard rules (never violate)

1. **Never push directly to `main`.** Always create a feature branch (`feat/`, `fix/`, `chore/`, `docs/`) and open a PR.
2. **Migrations in `backend/alembic/versions/` are immutable.** Never edit an existing migration file — add a new one for any schema change.
3. **Never commit secrets.** `.env` is gitignored. Use `.env.example` for placeholder values.
4. **No `--no-verify`, no hook skips, no `dangerouslySetInnerHTML` without sanitization.**

---

## Service-layer contract (backend)

When generating or modifying code in `backend/app/services/**`:

- Services call `db.add()`, `db.flush()`, `db.refresh()` — **never** `db.commit()`. Routes commit.
- Services raise from `app.core.exceptions` — **never** raise `HTTPException`. The global handler in `main.py` maps to HTTP codes.
- RBAC checks live at **both** route and service layer (defence-in-depth). Keep both.

### Security guards — preserve these

| File | Guard |
|------|-------|
| `services/report_service.py` | Self-report blocked (user cannot report own content) |
| `services/moderation_service.py` | Moderators cannot act on `MODERATOR` / `ADMIN` / `HEAD_ADMIN` roles |
| `services/case_service.py` | Helpers cannot join cases in `CLOSURE_REQUESTED` state |
| `api/v1/posts.py` | Visibility check on non-public reads; soft-delete guard uses `scalar_one_or_none()` |

---

## Schema discipline (backend)

`backend/app/schemas/**`:

- **Response schemas MUST NOT include**: `password_hash`, `refresh_token`, `otp_code`, internal IDs, soft-delete flags.
- Use `Field(exclude=True)` or a separate `Read` schema.
- Input schemas use `EmailStr`, `PhoneNumber` validators.

---

## Frontend rules

- Next.js 16 App Router. **Server components by default** — add `"use client"` only when the component needs interactivity.
- Never put secrets or tokens in client components.
- Use the typed API client in `frontend/lib/api/*.ts` — not raw `fetch`. One exception, on purpose: `putToPresignedUrl` in `uploads.ts`.
- Image components: use `next/image`, not raw `<img>`.
- ESLint 9 flat config (`eslint.config.mjs`) — don't reintroduce `.eslintrc`.

---

## Testing rules (backend)

`backend/tests/**`:

- **No DB mocking.** Tests hit `healall_test` PostgreSQL.
- Test auth pattern (see `backend/tests/conftest.py`):
  - Create `InviteCode` directly in DB (no signup API call)
  - Call `otp, _ = await auth_service.create_otp(db, user.email, "login")` to get the code
  - `users.phone_verified` is set without any check. It proves nothing, so never rely on it
  - Admin role: set on `User.roles` directly in DB (signup doesn't allow admin role)
- Feed tests: seed `Post` with `status=PostStatus.ACTIVE.value` via ORM.
- Cases: no `POST /v1/cases` endpoint — seed `Case` + `Post` via ORM.
- No `@pytest.mark.skip` without a linked issue. No bare `assert True`. No `time.sleep()` — use proper waits.

---

## Infrastructure quirks (production)

- **The API runs on AWS Lambda**, which freezes once a response is returned. Work meant for after the response goes through `app.core.after_response`, never `background_tasks.add_task` directly.
- **Email goes through Resend** over HTTPS, not SMTP.
- **No Celery worker runs in production.** The code is in `backend/app/worker/`.

---

## Coding style

- **Files under ~500 lines.** Split at natural seams.
- **Default to writing no comments.** Only add a comment when the WHY is non-obvious — a hidden constraint, a subtle invariant, a workaround for a specific bug.
- **No marketing language** in code, comments, or commit messages ("seamlessly", "robust", "leverage", "powerful").
- **No vague hedging**: "might want to consider", "perhaps you could". State directly.
- Prefer **editing existing files** over creating new ones.
- Parallelise independent operations.

---

## Commits & PRs

- Branch naming: `feat/`, `fix/`, `chore/`, `docs/` prefixes.
- Commit subjects ≤50 chars. Body explains "why", not "what".
- Use Conventional Commits style (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).

---

## Quick navigation

| Question | Where |
|----------|-------|
| API shape | `backend/app/api/v1/X.py` → `schemas/X.py` |
| State transitions | `services/*_service.py` |
| Auth-gating | `deps.py` + route `Depends(...)` |
| Frontend API client | `frontend/lib/api/*.ts` |
| Test auth fixtures | `backend/tests/conftest.py` |

---

## Don'ts

- ❌ Don't suggest `git push` to `main`.
- ❌ Don't edit existing Alembic migrations.
- ❌ Don't use `db.commit()` inside a service function.
- ❌ Don't raise `HTTPException` from a service.
- ❌ Don't mock the database in tests.
- ❌ Don't include sensitive fields in response schemas.
- ❌ Don't use `--no-verify` on git commands.
- ❌ Don't pin npm packages to `*` or `latest`.
- ❌ Don't reintroduce `.eslintrc` (project uses flat config).
- ❌ Don't use raw `<img>` in Next.js — use `next/image`.

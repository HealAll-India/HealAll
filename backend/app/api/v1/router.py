"""Main v1 router aggregating all routes."""

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    ai_triage,
    announcements,
    auth,
    batch,
    cases,
    comments,
    community_verification,
    feed,
    google_auth,
    identity,
    invites,
    issue_reports,
    members,
    messages,
    moderation,
    posts,
    public,
    push,
    reports,
    uploads,
    users,
    verification,
    whatsapp_auth,
    whatsapp_webhook,
)

router = APIRouter(prefix="/v1")

router.include_router(batch.router)
router.include_router(auth.router)
router.include_router(google_auth.router)
router.include_router(whatsapp_auth.router)
router.include_router(whatsapp_webhook.router)
router.include_router(invites.router)
router.include_router(users.router)
router.include_router(members.router)
router.include_router(posts.router)
router.include_router(comments.router)
router.include_router(feed.router)
router.include_router(verification.router)
router.include_router(community_verification.router)
router.include_router(cases.router)
router.include_router(messages.router)
router.include_router(reports.router)
router.include_router(moderation.router)
router.include_router(ai_triage.router)
router.include_router(uploads.router)
router.include_router(admin.router)
router.include_router(identity.router)
router.include_router(identity.admin_router)
router.include_router(issue_reports.router)
router.include_router(public.router)
router.include_router(push.router)
router.include_router(announcements.router)

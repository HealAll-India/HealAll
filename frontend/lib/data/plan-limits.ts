/**
 * What HealAll's free plans allow, for the analytics page. Checked on each
 * provider's own site on 27 December 2026: update these when a plan changes.
 */
export const PLAN_LIMITS = {
  /** Neon free plan: past this, nothing new can be saved. */
  databaseBytes: 1024 ** 3,
  /** Resend free plan: past these, sign-in codes may not go out. Days are UTC. */
  emailsPerDay: 100,
  emailsPerMonth: 3000,
} as const;

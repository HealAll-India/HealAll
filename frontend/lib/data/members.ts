/**
 * Whether the members page can be opened.
 *
 * Off, /members is a 404 and nothing links to it, but members can already hide
 * themselves in their privacy settings. Turn it on together with LIST_IS_OPEN
 * in backend/app/services/member_list_service.py, no sooner than the date below.
 */
export const MEMBERS_PAGE_OPEN: boolean = false;

/** The date the privacy policy, sign-up and the switch give for the list opening. */
export const MEMBERS_LIST_OPENS = "January 6, 2027";

/**
 * Tags members can give themselves. HealAll checks none of them, so nothing
 * here may sound like a team role, a licensed profession or a need for help.
 * Keep in step with MemberTag in backend/app/core/constants.py.
 */
export const MEMBER_TAGS: Record<string, string> = {
  here_to_help: "Here to help",
  community_volunteer: "Community volunteer",
  student: "Student",
  working_professional: "Working professional",
  business_owner: "Business owner",
  homemaker: "Homemaker",
  artist: "Artist",
  retired: "Retired",
};

/**
 * Public changelog.
 *
 * Owner-only edits: this file is committed to the repository, so only
 * maintainers with merge access can update it. Add a new entry to the
 * top of the array for each shipped release.
 */

export type ChangelogTag = "feature" | "fix" | "infra" | "chore";

export interface ChangelogItem {
  tag: ChangelogTag;
  text: string;
}

export interface ChangelogEntry {
  version: string;
  date: string; // YYYY-MM-DD
  title?: string;
  items: ChangelogItem[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "v0.22.0",
    date: "2027-01-02",
    title: "HealAll is open to everyone",
    items: [
      { tag: "feature", text: "Anyone in India who is 18 or over can join without an invite code. Look around, and ask for help with one request at a time." },
      { tag: "feature", text: "You need an invite code only to comment, chat with members and help others. Add one on your profile any time." },
      { tag: "feature", text: "The Terms, privacy policy and community guidelines say so, and the guidelines are now 18 and over for everyone." }
    ]
  },
  {
    version: "v0.21.11",
    date: "2027-01-02",
    title: "Report issue reaches us",
    items: [
      { tag: "fix", text: "What you send with Report issue now arrives in the HealAll team's inbox. Leave your email address if you'd like a reply." }
    ]
  },
  {
    version: "v0.21.10",
    date: "2027-01-01",
    title: "Blocks, photos and sign-in, tidied up",
    items: [
      { tag: "fix", text: "After a block, neither of you can open the other's requests or their comments, not even with a direct link." },
      { tag: "fix", text: "Capital letters in your email address no longer matter when you sign in." },
      { tag: "fix", text: "When you change or remove your profile photo, the old one is taken down." },
      { tag: "fix", text: "Report issue now tells you when a report couldn't be sent, and reminds you to leave out names and phone numbers." }
    ]
  },
  {
    version: "v0.21.9",
    date: "2027-01-01",
    title: "Clear word when a code can't be sent",
    items: [
      { tag: "fix", text: "If HealAll can't email your sign-in code, the page now says so and points you to Google, instead of saying the code was sent." }
    ]
  },
  {
    version: "v0.21.8",
    date: "2027-01-01",
    title: "First names until you add a code",
    items: [
      { tag: "feature", text: "People without an invite code will see members' first names only, and no members list. Members see what they saw before." },
      { tag: "feature", text: "Without a code you can still start a chat with a helper you accepted on your own request." }
    ]
  },
  {
    version: "v0.21.7",
    date: "2027-01-01",
    title: "What an invite code opens",
    items: [
      { tag: "feature", text: "Posting, commenting, chatting and helping need an invite code. Everyone who is a member today already has theirs, so nothing changes for them." },
      { tag: "feature", text: "Anyone without a code will be able to look around, and ask for help with one request at a time that the HealAll team checks first." },
      { tag: "fix", text: "Invite codes typed in small letters work too." }
    ]
  },
  {
    version: "v0.21.6",
    date: "2027-01-01",
    title: "Help requests are for members",
    items: [
      { tag: "feature", text: "Only members see the list of help requests, who asked, and the comments. Search engines are told not to list requests." },
      { tag: "feature", text: "Someone you send a request's link to still sees the request and its city, without the name of the person who asked." }
    ]
  },
  {
    version: "v0.21.5",
    date: "2026-12-31",
    title: "ID photos at any angle",
    items: [
      { tag: "fix", text: "Verify your ID reads the Aadhaar QR code from photos that are slanted, bent, dark or a little blurred. The photo still stays on your device." },
      { tag: "feature", text: "A sideways photo of another ID can be turned upright before you send it." }
    ]
  },
  {
    version: "v0.21.3",
    date: "2026-12-31",
    items: [
      { tag: "fix", text: "The news bar on the home page is there from the start, so it no longer pushes the page down." },
    ],
  },
  {
    version: "v0.21.2",
    date: "2026-12-31",
    title: "Lighter pages, better link previews",
    items: [
      { tag: "fix", text: "Announcements show as soon as the page opens, and nothing jumps while they load." },
      { tag: "fix", text: "Every page downloads about 270 KB less on a first visit. The Hindi letters now load only when a page has Hindi on it." },
      { tag: "fix", text: "A shared link to a HealAll page shows that page's own title and a proper picture, not the home page's." }
    ]
  },
  {
    version: "v0.21.1",
    date: "2026-12-30",
    title: "Faster pages",
    items: [
      { tag: "fix", text: "Requests, announcements, messages and your own posts open faster. HealAll's server asks its database fewer questions, and signed-in pages take a shorter route from India." }
    ]
  },
  {
    version: "v0.21.0",
    date: "2026-12-30",
    title: "Safer home visits",
    items: [
      { tag: "feature", text: "Once ID checks open, a helper you accept sees your exact address only after their ID is verified. Until then they see the area and can help without a visit. Helpers already on a case keep what they see." },
      { tag: "feature", text: "Requests and offers to help will show whether the person's ID was checked. Asking for help never needs an ID, and Aadhaar is never the only choice." },
      { tag: "feature", text: "Members who haven't verified an ID will see a short notice about it, which stays away for 14 days once closed." }
    ]
  },
  {
    version: "v0.20.1",
    date: "2026-12-30",
    title: "The newest version, without closing the app",
    items: [
      { tag: "fix", text: "When you come back to HealAll after an update, in the Android app or a browser tab left open, the page now loads the new version by itself. It waits if you're writing something, have a form open or are sending something." }
    ]
  },
  {
    version: "v0.20.0",
    date: "2026-12-29",
    title: "Choose whether you're in the members list",
    items: [
      { tag: "feature", text: "A members list opens on January 6, 2027. Signed-in members will see each other's name, photo, city and skills, never a phone number, an email or who asked for help." },
      { tag: "feature", text: "You can hide yourself from it now: open your profile, go to Privacy and turn off \"Show me in the members list\"." },
      { tag: "feature", text: "You can pick a tag for yourself, such as Student or Here to help, under Edit profile. It's your own word, not something HealAll checks." },
      { tag: "fix", text: "The Verified badge now says what we check: the email address, not the phone number." }
    ]
  },
  {
    version: "v0.19.0",
    date: "2026-12-29",
    title: "Share an announcement",
    items: [
      { tag: "feature", text: "Every announcement has a Share button, with or without an account. Send it on WhatsApp, or get a ready-made picture for your Instagram or WhatsApp story. You choose where it goes and post it yourself." },
      { tag: "feature", text: "Each announcement has its own link, with a preview when you send it to someone." },
      { tag: "feature", text: "Admins see the ways to share as soon as they post an announcement." }
    ]
  },
  {
    version: "v0.18.4",
    date: "2026-12-29",
    title: "Announcements can reach your phone",
    items: [
      { tag: "feature", text: "Turn on notifications in your profile to get an alert on your phone or computer when the HealAll team posts an announcement, someone messages you, or someone offers to help." },
      { tag: "fix", text: "Alerts are now sent as urgent, so an idle phone shows them sooner and is less likely to miss one." }
    ]
  },
  {
    version: "v0.18.3",
    date: "2026-12-29",
    title: "Clearer words on Verify and Report issue",
    items: [
      { tag: "fix", text: "The Verify page now says plainly that you confirm your email to start voting, and a vote tells you how many approvals the request has." },
      { tag: "fix", text: "The Report issue form says when a description is too short, instead of saying it couldn't send." }
    ]
  },
  {
    version: "v0.18.2",
    date: "2026-12-29",
    title: "Reviewers can take back their own request",
    items: [
      { tag: "fix", text: "A reviewer who finds their own request in the verification queue can now reject it to take it out. Verifying it, or asking for more details, still needs another reviewer." },
      { tag: "fix", text: "The bar at the top of the page is solid again, so buttons no longer show through it while you scroll." }
    ]
  },
  {
    version: "v0.18.1",
    date: "2026-12-29",
    title: "Invite links fill in your code",
    items: [
      { tag: "feature", text: "Opening an invite link fills in the code on the sign-up page. You can still change it before you join." },
      { tag: "feature", text: "Admins can copy a sign-up link for each invite code, next to the code itself." }
    ]
  },
  {
    version: "v0.18.0",
    date: "2026-12-29",
    title: "See how many people visit",
    items: [
      { tag: "feature", text: "The home page shows how many people visited HealAll today and since we started counting, once there are enough to show." },
      { tag: "feature", text: "We keep only totals, never who visited or which pages they opened. The privacy policy, section 9, says how it works." }
    ]
  },
  {
    version: "v0.17.4",
    date: "2026-12-29",
    title: "Instagram's logo on its button",
    items: [
      { tag: "feature", text: "The Instagram button on the home page and the login page now shows Instagram's logo." }
    ]
  },
  {
    version: "v0.17.3",
    date: "2026-12-29",
    title: "Sign in with email or Google",
    items: [
      { tag: "fix", text: "Sign-in codes come by email only. HealAll doesn't send codes by text message, so sign in with your email or with Google." }
    ]
  },
  {
    version: "v0.17.2",
    date: "2026-12-29",
    title: "See new announcements as soon as you open HealAll",
    items: [
      { tag: "feature", text: "When the HealAll team posts an announcement you haven't seen, a notice at the top of the page shows its title. Tap it to read, or dismiss it." }
    ]
  },
  {
    version: "v0.17.1",
    date: "2026-12-29",
    title: "What HealAll is for, in plain words",
    items: [
      { tag: "feature", text: "The home page now says what you can do on HealAll and why we ask for your Google account." }
    ]
  },
  {
    version: "v0.17.0",
    date: "2026-12-29",
    title: "News from the HealAll team",
    items: [
      { tag: "feature", text: "A new Announcements page has news from the HealAll team. You can read it without signing in." },
      { tag: "feature", text: "The megaphone in the top bar takes you there, and shows members how many they haven't read." }
    ]
  },
  {
    version: "v0.16.1",
    date: "2026-12-29",
    title: "Find us on Instagram",
    items: [
      { tag: "feature", text: "The home page and the login page now link to HealAll on Instagram and to our WhatsApp community page." }
    ]
  },
  {
    version: "v0.16.0",
    date: "2026-12-29",
    title: "Find requests in your society, and ask for someone else",
    items: [
      { tag: "feature", text: "You can add your housing society to a request if you want to. Choose a city in the feed, then a society, to see the requests there." },
      { tag: "feature", text: "You can ask for help for someone else, with their OK. You stay the contact, and members don't see who it's for." },
      { tag: "feature", text: "Only signed-in members see your society, and you can take it off a request at any time." }
    ]
  },
  {
    version: "v0.15.0",
    date: "2026-12-29",
    title: "Analytics for admins",
    items: [
      { tag: "feature", text: "Admins get an Analytics page: members and usage per month as totals only, with no cookies and nothing about any one member." },
      { tag: "fix", text: "Sign-in codes are now deleted as soon as you use them." }
    ]
  },
  {
    version: "v0.14.0",
    date: "2026-12-28",
    title: "You choose who comes to help",
    items: [
      { tag: "feature", text: "Your exact address now shows only to helpers you accept, your case's coordinator, the verifiers who checked your request and HealAll admins. Everyone else sees the approximate area." },
      { tag: "feature", text: "Want to help with a request in person? Use Ask to join on its page. If your notifications are on, you'll get one when you're accepted." },
      { tag: "feature", text: "Redesigned case pages: who is helping, private notes with the newest first, and a clear way to close a case or stop helping." },
      { tag: "fix", text: "When a case is closed, its request leaves the feed, so nobody offers help that's no longer needed." },
      { tag: "fix", text: "Sign-up accepts your mobile number however you type it: with 0, 91 or +91 in front, or with spaces." },
      { tag: "fix", text: "Sign in with Google or with a code sent to your email." }
    ]
  },
  {
    version: "v0.13.0",
    date: "2026-12-27",
    title: "Join the community on WhatsApp",
    items: [
      { tag: "feature", text: "A new Community page says what our WhatsApp group is for and how to stay safe there, with a button to ask to join." },
      { tag: "feature", text: "The WhatsApp icon in the top bar, a card on the home page and links in the footer and the Me tab take you there." }
    ]
  },
  {
    version: "v0.12.0",
    date: "2026-12-26",
    title: "HealAll is back, with more ways to stay safe",
    items: [
      { tag: "feature", text: "In a chat, you can now report or block the other member, and unblock them later from your profile." },
      { tag: "feature", text: "Joining now asks you to confirm that you're 18 or over and agree to the Terms and Community guidelines." },
      { tag: "fix", text: "HealAll is back online after the move to our new servers in Mumbai." },
      { tag: "fix", text: "Google sign-in now works on slow connections, including in the Android app." },
      { tag: "feature", text: "Redesigned invite and case pages for staff, matching the rest of the staff tools." },
      { tag: "fix", text: "The home page and the sign-up page no longer scroll sideways on phones." },
      { tag: "fix", text: "The map on the Ask form no longer slides over the top bar when you scroll." },
      { tag: "fix", text: "The home and sign-up pages now say how to get an invite code." },
      { tag: "fix", text: "A broken or old link now shows a friendly page with a way back, instead of a bare 404." }
    ]
  },
  {
    version: "v0.11.0",
    date: "2026-12-23",
    title: "Offers of help reach you, and a cleaner app",
    items: [
      { tag: "feature", text: "Messages now has a Requests section, so the person who asked for help sees every offer and can accept it." },
      { tag: "feature", text: "Cleaner phone screens for requests, the Ask form, your profile and sign-up." },
      { tag: "feature", text: "The Android app gets white system bars, a heart notification badge and a themed icon." },
      { tag: "feature", text: "Redesigned dashboard, moderation and verification pages for staff, with clear counts of what needs attention." },
      { tag: "fix", text: "Verifiers now see the full text of a request before they approve it." },
      { tag: "fix", text: "Reports can only be made on live requests, so moderators can always open what was reported." },
      { tag: "fix", text: "Account emails now come from our own healallindia.com address." },
      { tag: "chore", text: "Dependency updates." }
    ]
  },
  {
    version: "v0.10.0",
    date: "2026-11-28",
    title: "Safer, faster and ready for Android",
    items: [
      { tag: "feature", text: "HealAll is now for adults 18 and over. Members under 18 get an email a week before their account closes." },
      { tag: "feature", text: "Delete your account yourself, and a public child safety page." },
      { tag: "feature", text: "Notifications for new messages, comments and offers of help." },
      { tag: "feature", text: "Groundwork for the HealAll Android app on Google Play." },
      { tag: "fix", text: "Pages load much faster: each page now downloads about 0.3 MB of code instead of 2.5 MB." },
      { tag: "fix", text: "Wrong sign-in codes are counted, so the five-try limit always holds." },
      { tag: "fix", text: "Uploads are checked for size and file type, and only the owner of a request can attach files to it." },
      { tag: "fix", text: "Security fixes across sign-in, uploads and the website's content rules." },
      { tag: "infra", text: "We're moving the HealAll servers to AWS in Mumbai, set up to cost nothing when idle." }
    ]
  },
  {
    version: "v0.9.0",
    date: "2026-11-12",
    title: "Install HealAll and stay signed in",
    items: [
      { tag: "feature", text: "Install HealAll on your phone's home screen. An offline page shows when you lose signal." },
      { tag: "feature", text: "Messages show who you're talking to, with the newest messages first." },
      { tag: "fix", text: "You now stay signed in, can type your phone number the way you usually write it, and sign in in two short steps." },
      { tag: "fix", text: "Limits on how often each action can be repeated now work as intended." },
      { tag: "fix", text: "Security update to the framework the website runs on." }
    ]
  },
  {
    version: "v0.8.0",
    date: "2026-10-22",
    title: "A new look and a better feed",
    items: [
      { tag: "feature", text: "A new, more accessible design across the whole app." },
      { tag: "feature", text: "A redesigned feed with filters, and a panel showing requests waiting on you." },
      { tag: "feature", text: "AI suggestions help moderators sort reports. A person always makes the decision." },
      { tag: "fix", text: "The feed now puts the most urgent requests first." },
      { tag: "fix", text: "Moderation actions apply to the reported member, never to the person who reported." },
      { tag: "fix", text: "Community verification votes now save correctly." }
    ]
  },
  {
    version: "v0.7.0",
    date: "2026-06-11",
    title: "Maps, live stats and safer Google sign-in",
    items: [
      { tag: "feature", text: "A map on every request page, and a menu for phones." },
      { tag: "feature", text: "Live community numbers and real requests on the home page for visitors." },
      { tag: "feature", text: "Shared requests show a proper preview card, and search engines can find public pages." },
      { tag: "feature", text: "Safer Google sign-in." },
      { tag: "fix", text: "Maps now show on the live site." },
      { tag: "fix", text: "The Community Guidelines open on every device, including phones." },
      { tag: "fix", text: "Google sign-up accepts more phone number formats and explains form errors clearly." }
    ]
  },
  {
    version: "v0.6.0",
    date: "2026-05-20",
    title: "Feedback button, contributors and changelog",
    items: [
      { tag: "feature", text: "A \"Report an issue\" button on the home page that sends your report to the team by email or GitHub." },
      { tag: "feature", text: "A Contributors page listing the people who build HealAll." },
      { tag: "feature", text: "This Changelog page." },
      { tag: "fix", text: "Better layout on phones for the home page and new pages." }
    ]
  },
  {
    version: "v0.5.0",
    date: "2026-04-24",
    title: "Profile photos",
    items: [
      { tag: "feature", text: "Add a profile photo." },
      { tag: "infra", text: "Secure storage for photos and documents." }
    ]
  },
  {
    version: "v0.4.0",
    date: "2026-04-20",
    title: "HealAll goes live",
    items: [
      { tag: "feature", text: "healallindia.com opens to its first members." },
      { tag: "feature", text: "Community verification voting, and a location pin with directions on each request." },
      { tag: "fix", text: "A clear message when a request can't be shown, instead of a generic error." }
    ]
  }
];

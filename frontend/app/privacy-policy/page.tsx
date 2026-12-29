import Link from "next/link";

export const metadata = {
  title: "Privacy Policy · HealAll",
  description: "How HealAll collects, uses, and protects your personal information.",
};

export default function PrivacyPolicyPage() {
  return (
    <main style={{ maxWidth: "720px", margin: "0 auto", padding: "3rem 1.5rem 5rem" }}>
      <div style={{ marginBottom: "2.5rem" }}>
        <p style={{ fontSize: "13px", color: "#9ca3af", margin: "0 0 8px" }}>Last updated: December 29, 2026</p>
        <h1 style={{ fontSize: "32px", fontWeight: 800, color: "#111827", margin: "0 0 12px" }}>Privacy Policy</h1>
        <p style={{ fontSize: "16px", color: "#6b7280", lineHeight: 1.7, margin: 0 }}>
          HealAll (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;) is committed to protecting your privacy.
          This policy explains what data we collect, why we collect it, and how we protect it.
        </p>
      </div>

      <Section title="1. Who We Are">
        <p>
          HealAll is an invite-only mutual-aid platform connecting people across India who need help with
          people who can offer it. We operate at{" "}
          <a href="https://healallindia.com" style={{ color: "#16a34a" }}>healallindia.com</a>.
        </p>
        <p>Contact: <a href="mailto:hello@healallindia.com" style={{ color: "#16a34a" }}>hello@healallindia.com</a></p>
      </Section>

      <Section title="2. Information We Collect">
        <h3>Information you provide directly</h3>
        <ul>
          <li><strong>Account details:</strong> Full name, phone number, email address, city, age range</li>
          <li><strong>Roles:</strong> Whether you are seeking help, offering help, or both</li>
          <li><strong>Invite code:</strong> Used to verify you were invited to join</li>
          <li><strong>Profile information:</strong> Bio, skills, avatar image (optional)</li>
          <li><strong>Posts &amp; messages:</strong> Help requests, comments, and direct messages you create</li>
          <li><strong>Post location:</strong> The city, address and pincode you add to a help request, which are required. A map pin, and your device location if you choose &ldquo;use my location&rdquo; on the map, are optional</li>
          <li><strong>Your society (optional):</strong> The housing society you add to a help request. Leave out the tower and flat</li>
          <li><strong>Asking for someone else (optional):</strong> That a request is for a relative, a friend, a child in your care or another person. Please leave out their name, phone number and medical details</li>
          <li><strong>Photos (optional):</strong> Images you attach to posts</li>
          <li><strong>Notifications (optional):</strong> If you turn on notifications, the push address your browser gives us for each device and that device&rsquo;s browser name. Notifications never include message, comment or post text, and turning them off or signing out deletes that device&rsquo;s push address</li>
        </ul>

        <h3>Information from Google (if you sign in with Google)</h3>
        <p>
          When you choose &ldquo;Sign in with Google&rdquo;, Google sends us a signed
          ID token containing the scopes we request. We request only the
          following non-sensitive OpenID Connect scopes:
        </p>
        <ul>
          <li><code>openid</code>: confirms your Google account identity</li>
          <li><code>email</code>: your Google account email address</li>
          <li><code>profile</code>: your display name and (optionally) profile picture URL</li>
        </ul>
        <p>From the ID token we store:</p>
        <ul>
          <li>Your verified Google email</li>
          <li>Your display name (used as your HealAll name on first sign-up)</li>
          <li>A unique Google subject identifier (<code>sub</code>) used only to link your Google account to your HealAll account on subsequent sign-ins</li>
        </ul>
        <p>
          We do <strong>not</strong> receive your Google password and we do
          <strong> not</strong> request access to Google Drive, Gmail, Calendar,
          Contacts, or any other Google product. We do not use Google Sign-In
          to send you marketing or transfer your data to third parties.
        </p>

        <h3>Information from WhatsApp (if you choose &ldquo;Continue with WhatsApp&rdquo;)</h3>
        <p>
          You send HealAll one ready-written WhatsApp message. WhatsApp is run by Meta, which passes the message to us
          with your WhatsApp phone number, the ID it gives you for our business, your WhatsApp profile name and your
          username if you have one. We never message you back on WhatsApp.
        </p>
        <ul>
          <li>We keep your WhatsApp number and that ID on your account, so that WhatsApp can sign you in. If WhatsApp hides your number, we keep only the ID</li>
          <li>We don&rsquo;t keep the message, your WhatsApp profile name or your username</li>
          <li>Other members can&rsquo;t see your WhatsApp number, unless it is also your phone number here and you choose to show that on your profile</li>
          <li>You can stop this from your profile at any time. We then delete the number and the ID</li>
        </ul>

        <h3>Automatically collected information</h3>
        <ul>
          <li>IP address and browser/device type (for security and rate limiting)</li>
          <li>Pages visited and actions taken within the platform (for service improvement)</li>
        </ul>
      </Section>

      <Section title="3. How We Use Your Information">
        <ul>
          <li><strong>Account creation and authentication</strong>: verify identity via a code by email, Google or WhatsApp</li>
          <li><strong>Platform functionality</strong>: match help seekers with helpers, display your profile and posts</li>
          <li><strong>Communications</strong>: send OTP codes, welcome emails, and important service updates</li>
          <li><strong>Safety and moderation</strong>: detect fraud, prevent abuse, enforce community guidelines</li>
          <li><strong>Legal compliance</strong>: comply with applicable Indian law</li>
        </ul>
        <p>We do <strong>not</strong> sell your personal data. We do <strong>not</strong> use your data for advertising.</p>
      </Section>

      <Section title="4. Data Sharing">
        <p>We share data only with:</p>
        <ul>
          <li>
            <strong>Other users</strong>: your name, city, roles, and posts are visible to other HealAll members.
            If you add your society to a request, signed-in members see it next to your name until you remove it. They
            see that a request is for someone else, but only you and our verifiers see who that is to you. People who
            aren&rsquo;t signed in see neither.
            Email and phone are hidden by default; you can choose to share them in privacy settings.
          </li>
          <li>
            <strong>Service providers</strong>: we use third-party services to operate the platform:
            <ul style={{ marginTop: "8px" }}>
              <li>Neon (PostgreSQL database hosting, EU region)</li>
              <li>Upstash (Redis caching)</li>
              <li>Amazon Web Services (S3 object storage for media uploads, ap-south-1 region)</li>
              <li>Resend (transactional email delivery)</li>
              <li>Meta (WhatsApp), only if you choose &ldquo;Continue with WhatsApp&rdquo;: Meta delivers your message to us, so it knows that you contacted HealAll. Its own privacy policy covers what it does with that</li>
              <li>Google (OAuth authentication; ID-token-only flow)</li>
              <li>Vercel (frontend hosting, CDN, and anonymous page-speed measurements through Vercel Speed Insights)</li>
              <li>Amazon Web Services Lambda (backend API hosting, Mumbai ap-south-1 region)</li>
              <li>Sentry (error monitoring; no personally identifiable payloads are sent)</li>
              <li>Your browser&rsquo;s push service (Google, Mozilla, Apple or Microsoft), which delivers notifications you turn on; they see that a notification was sent to your device, not its text</li>
              <li>
                Groq, with Google Gemini as a fallback (AI-assisted moderation triage). When a moderator asks for a
                suggestion on a report, we send only the text of the reported content and the report reason, after
                masking emails, phone numbers, ID numbers, links and @handles. We never send who reported it or who
                it is about. The AI only suggests; a human moderator makes every decision.
              </li>
            </ul>
            All providers are contractually bound to protect your data.
          </li>
          <li>
            <strong>Law enforcement</strong>: only when required by valid legal process under Indian law.
          </li>
        </ul>
      </Section>

      <Section title="5. Data Storage and Security">
        <ul>
          <li>Data is stored on servers located in cloud infrastructure with encryption at rest and in transit (TLS)</li>
          <li>Passwords are never stored. We use OTP-based authentication</li>
          <li>Access tokens use short-lived JWTs (15 minutes); refresh tokens are stored as hashed values</li>
          <li>We implement rate limiting and abuse detection to protect accounts</li>
        </ul>
      </Section>

      <Section title="6. Data Retention">
        <ul>
          <li>Account data is retained while your account is active</li>
          <li>OTP codes expire within 10 minutes and are deleted after use</li>
          <li>Codes for WhatsApp work once, for 10 minutes. The record of who sent one is deleted when anyone next signs in to HealAll, once it is an hour old. Your number stays on your account only if you let WhatsApp sign you in</li>
          <li>When you delete your account in the app, your account and its data are deleted immediately, and your uploaded photos within 30 days</li>
          <li>If you ask us to delete your account by email, we do it within 30 days</li>
          <li>Encrypted backups expire within 30 days; we keep data longer only where Indian law requires it</li>
        </ul>
      </Section>

      <Section title="7. Your Rights">
        <p>You have the right to:</p>
        <ul>
          <li><strong>Access</strong>: request a copy of data we hold about you</li>
          <li><strong>Correction</strong>: update incorrect information via your profile settings</li>
          <li><strong>Deletion</strong>: delete your account from your profile in the app, or by email. See <Link href="/delete-account" style={{ color: "#16a34a" }}>how to delete your account</Link></li>
          <li><strong>Portability</strong>: request your data in a machine-readable format</li>
          <li><strong>Withdraw consent</strong>: stop using the platform at any time</li>
        </ul>
        <p>
          To exercise these rights, email{" "}
          <a href="mailto:hello@healallindia.com" style={{ color: "#16a34a" }}>hello@healallindia.com</a>.
        </p>
      </Section>

      <Section title="8. Children">
        <p>
          HealAll is for people aged 18 and over. We do not knowingly collect data from anyone under 18.
          If we learn that an account belongs to someone under 18, we close it and delete its data. If you
          believe a child has created an account, please contact us immediately.
        </p>
        <p>
          Read our <Link href="/child-safety" style={{ color: "#16a34a" }}>child safety standards</Link> to see
          what we ban and how to report it.
        </p>
      </Section>

      <Section title="9. Cookies and Local Storage">
        <p>
          We use these cookies and entries saved in your browser:
        </p>
        <ul>
          <li>
            <strong><code>healall_refresh</code></strong>: an httpOnly, secure cookie storing your refresh
            token. Cannot be read by JavaScript.
          </li>
          <li>
            <strong><code>healall-auth</code> (localStorage)</strong>: stores your access token and basic
            profile information on your device for session persistence. Cleared on logout.
          </li>
          <li>
            <strong><code>healall_whatsapp</code> and <code>healall_whatsapp_known</code></strong>: httpOnly, secure
            cookies, set only if you use WhatsApp to sign in. The first ties your message to your browser for up to 40
            minutes. The second marks a browser you have used before, so we can email you about a new one.
          </li>
          <li>
            <strong><code>healall-whatsapp</code> (sessionStorage)</strong>: the message waiting to be sent, or the number
            just confirmed. Gone when you close the tab or sign out.
          </li>
          <li>
            <strong><code>healall-visit</code> (localStorage)</strong>: the last date this browser was counted in
            our visitor totals, so we count it once a day. It holds only that date and stays until you clear this
            site&rsquo;s data in your browser.
          </li>
        </ul>
        <p>
          The visitor totals show how many people use HealAll. Your browser tells us only whether it has been counted
          before, and we store only totals for each day: not who visited, and not which pages they opened. We use your IP
          address for up to an hour to stop repeated counting, and don&rsquo;t store it with the totals.
        </p>
        <p>We do not use tracking, analytics, or advertising cookies.</p>
      </Section>

      <Section title="10. Changes to This Policy">
        <p>
          We may update this policy. We will notify users via email for material changes.
          Continued use of HealAll after changes constitutes acceptance of the updated policy.
        </p>
      </Section>

      <Section title="11. Contact">
        <p>
          Questions or concerns about this policy:{" "}
          <a href="mailto:hello@healallindia.com" style={{ color: "#16a34a" }}>hello@healallindia.com</a>
        </p>
        <p>We aim to respond within 7 business days.</p>
      </Section>

      <div style={{ marginTop: "3rem", padding: "20px 24px", background: "#f9fafb", borderRadius: "12px", border: "1px solid #e5e7eb" }}>
        <p style={{ margin: 0, fontSize: "13px", color: "#6b7280" }}>
          Also see:{" "}
          <Link href="/terms" style={{ color: "#16a34a", fontWeight: 600 }}>Terms of Service</Link>
          {" "}&middot;{" "}
          <Link href="/#community-guidelines" style={{ color: "#16a34a", fontWeight: 600 }}>Community Guidelines</Link>
        </p>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: "2.5rem" }}>
      <h2 style={{ fontSize: "20px", fontWeight: 700, color: "#111827", margin: "0 0 16px", paddingBottom: "10px", borderBottom: "1px solid #e5e7eb" }}>
        {title}
      </h2>
      <div style={{ fontSize: "15px", color: "#374151", lineHeight: 1.75 }}>
        {children}
      </div>
    </section>
  );
}

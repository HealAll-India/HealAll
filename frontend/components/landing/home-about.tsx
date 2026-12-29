import Link from "next/link";

/**
 * Says plainly what HealAll does and why it asks for a Google account.
 * Google's check of our sign-in screen reads the home page for both, so keep
 * this in step with the "Information from Google" part of the privacy policy.
 */
export function HomeAbout() {
  return (
    <section className="hsec" aria-labelledby="home-about-title">
      <div className="hsec__card">
        <div className="hsec__head">
          <div>
            <span className="hsec__pill">About</span>
            <h2 id="home-about-title" className="hsec__title">What HealAll is for</h2>
            <p className="hsec__sub">
              HealAll is a website and app where people in India ask for help and offer it to each other. It&apos;s for adults aged 18 and over.
            </p>
          </div>
        </div>

        <div className="hsec__body">
          <div>
            <h3 className="home-about__heading">What you can do</h3>
            <ul className="home-about__list">
              <li>Ask for blood, medicine, shelter, food, fees or mentorship, for yourself or for someone else with their OK.</li>
              <li>See requests from other members and offer to help.</li>
              <li>Message each other to agree the details.</li>
              <li>Block or report anyone who makes you feel unsafe. Our moderators review reports.</li>
            </ul>
          </div>

          <div>
            <h3 className="home-about__heading">Why we ask for your Google account</h3>
            <p className="home-about__text">
              Signing in with Google is optional. You can use an emailed code instead.
            </p>
            <p className="home-about__text">
              If you choose Google, we get your name, email address and profile picture link. We use your name and email to create your HealAll account and sign you in. We can&apos;t see your Gmail, contacts, calendar or files, and we never sell your data or use it for ads.
            </p>
            <Link href="/privacy-policy" className="hsec__foot-link">Read the privacy policy</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

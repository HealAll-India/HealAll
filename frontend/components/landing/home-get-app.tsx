import Link from "next/link";
import { Smartphone } from "lucide-react";

/** The home page card that leads to /install. */
export function HomeGetApp() {
  return (
    <section className="hsec" aria-labelledby="home-get-app-title">
      <div className="hsec__card">
        <div className="hsec__head home-get-app">
          <div className="hsec__head-left">
            <span className="home-get-app__icon" aria-hidden="true"><Smartphone size={24} /></span>
            <div>
              <span className="hsec__pill">App</span>
              <h2 id="home-get-app-title" className="hsec__title">Get HealAll on your phone</h2>
              <p className="hsec__sub">
                Android and iPhone. Open it from your home screen like any other app, with the same account as the website.
              </p>
            </div>
          </div>
          <Link href="/install" className="btn-primary">Get the app</Link>
        </div>
      </div>
    </section>
  );
}

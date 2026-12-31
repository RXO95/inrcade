import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR, TERMS_EFFECTIVE } from '../../shared/policy';

export default function Terms() {
  return (
    <>
      <div className="title-row">
        <div>
          <h1>Terms of Service</h1>
          <p>Effective {TERMS_EFFECTIVE}</p>
        </div>
      </div>
      <div className="grid6">
        <section className="card span4">
          <div className="prose">
            <h2>What INRcade is</h2>
            <p>
              INRcade, run by {OPERATOR}, shows PC game prices from Steam, Epic Games Store, GOG and Microsoft Store in Indian rupees, plus Xbox console prices, with price history, alerts, reviews and
              comments. We don’t sell games. When you buy, you buy from the store, on the store’s website, under the store’s terms.
            </p>

            <h2>Free, with no hidden fees</h2>
            <ul>
              <li>INRcade is free. There is no subscription, no sign-up fee and no charge for alerts.</li>
              <li>We don’t take a commission and our store links carry no affiliate codes. If that ever changes, we’ll label those links and update these terms first.</li>
              <li>We never add anything to a store’s price. What you pay is between you and the store.</li>
            </ul>

            <h2>Prices can be out of date</h2>
            <ul>
              <li>We check prices automatically, every 30 minutes to every few hours. A store can change its price in between, so always confirm it on the store before you pay.</li>
              <li>Steam, Epic, Microsoft Store and Xbox prices are what each store shows for India, including GST where the store includes it.</li>
              <li>
                GOG charges Indian buyers in US dollars. We show an estimate in rupees, marked ≈. Your bank may add a currency conversion fee on top.
              </li>
              <li>We do our best to be accurate but can’t guarantee every price, discount or date, and we aren’t responsible for a store’s prices or decisions.</li>
            </ul>

            <h2>Your account</h2>
            <ul>
              <li>You must be 18 or older to sign in. One account per person.</li>
              <li>You sign in with Google; keep your Google account secure. You’re responsible for what is posted from your account.</li>
              <li>You can delete your account at any time from the menu under your picture.</li>
            </ul>

            <h2>Reviews and comments</h2>
            <ul>
              <li>Review only games you have played, in your own words. Every review is confirmed as your own honest opinion when you post it.</li>
              <li>No paid, gifted, swapped or otherwise rewarded reviews, no reviews of your own game or a competitor’s, and no reviews written for someone else.</li>
              <li>No spam, advertising, abuse, hate, harassment, personal information about others, or anything illegal.</li>
              <li>
                You keep ownership of what you write. You let us show it on INRcade for as long as it is up, and you can delete it any time.
              </li>
              <li>
                Anyone signed in can report a review or comment as fake, spam or abusive. After several reports it is hidden while we look at it. We may remove content or close
                accounts that break these rules.
              </li>
            </ul>

            <h2>Fair use of the site</h2>
            <p>
              Don’t overload or attack the site, get around its limits, or copy its data in bulk with automated tools. You can add up to 20 Steam games a day.
            </p>

            <h2>Names and pictures</h2>
            <p>
              Game names, cover art, screenshots, trailers, store names and logos belong to their owners and are shown only to identify the games and stores. INRcade isn’t affiliated with or endorsed by
              Steam, Valve, Epic Games, GOG or Microsoft.
            </p>

            <h2>Liability</h2>
            <p>
              INRcade is provided as is. To the extent the law allows, we are not liable for losses from relying on a price, a missed deal, a store’s actions, or the site being
              unavailable. Nothing here limits rights you have under Indian consumer law.
            </p>

            <h2>Changes and contact</h2>
            <p>
              If these terms change in a way that matters, we’ll show a notice and ask you to agree again before you can save anything. These terms are governed by the laws of
              India. Questions or complaints: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. See also our <Link to="/privacy">Privacy Policy</Link> and{' '}
              <Link to="/cookies">Cookie Policy</Link>.
            </p>
          </div>
        </section>
        <aside className="card span2" aria-labelledby="terms-short-h" style={{ alignSelf: 'start' }}>
          <h2 id="terms-short-h">In short</h2>
          <ul className="prose" style={{ marginTop: 14 }}>
            <li>Free. No fees, no commissions.</li>
            <li>You buy from the store at the store’s price; confirm it there before paying.</li>
            <li>GOG prices are estimates from US dollars.</li>
            <li>18+ to sign in.</li>
            <li>Honest reviews only, from people who played the game.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}

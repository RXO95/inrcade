import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR, TERMS_EFFECTIVE } from '../../shared/policy';

export default function Privacy() {
  return (
    <>
      <div className="title-row">
        <div>
          <h1>Privacy Policy</h1>
          <p>Effective {TERMS_EFFECTIVE}</p>
        </div>
      </div>
      <div className="grid6">
        <section className="card span4">
          <div className="prose">
            <h2>Who is responsible</h2>
            <p>
              INRcade is run by {OPERATOR}, who decides how your data is used (the “data fiduciary” under India’s Digital Personal Data Protection Act, 2023). Questions,
              requests and complaints: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>

            <h2>Browsing without an account</h2>
            <p>
              You can see prices, history, giveaways, reviews and comments without signing in. We don’t ask who you are, set no tracking cookies, and run no ads. We count visits with Cloudflare Web Analytics, which uses no cookies and doesn’t
              identify you: it records which page was opened, the site you came from, and your country, browser and device type, and shows us only totals.
            </p>

            <h2>What we collect when you sign in, and why</h2>
            <ul>
              <li>
                <strong>From Google:</strong> your first name, profile picture and a Google account ID. We use them to keep you signed in and to show who wrote a review or
                comment. We do not ask Google for your email address, contacts or anything else.
              </li>
              <li>
                <strong>What you save:</strong> your wishlist, target prices, free-game alert setting, which alerts you’ve read, your reviews and comments, reports you make,
                deals you upvote, and Steam games you add. We use them only to run those features for you. Upvotes show as a count on each game, never with your name.
              </li>
              <li>
                <strong>Your consent:</strong> which version of these terms you agreed to, and when.
              </li>
            </ul>
            <p>We never sell or rent your data, never share it for advertising, and never post anything to your Google account.</p>

            <h2>Who else handles data</h2>
            <ul>
              <li>
                <strong>Cloudflare</strong> hosts the site and its database. Like any web host it sees your IP address while serving a page, and keeps request logs for a few days to
                fix problems. It also counts visits for us, without cookies (above).
              </li>
              <li>
                <strong>Google</strong> handles sign-in.
              </li>
              <li>
                <strong>Steam, Epic Games, Microsoft and GOG</strong>: game pictures load from their servers, and so do trailers when you play one. Those servers see your IP address. When you click Buy or Claim you leave
                INRcade for that store, and its own privacy policy applies.
              </li>
            </ul>

            <h2>How long we keep it</h2>
            <p>
              As long as you have an account. Sign-in sessions end after 30 days, and upvotes are deleted 30 days after you make them. When you delete your account, everything above is deleted at once, except comments that other
              people replied to, which stay as “Comment deleted” with no name, so the replies still make sense.
            </p>

            <h2>Your rights</h2>
            <ul>
              <li>
                <strong>See your data:</strong> menu under your picture → <strong>Download my data</strong>.
              </li>
              <li>
                <strong>Correct it:</strong> edit or delete your reviews and comments; change your name or picture on Google and it updates the next time you sign in.
              </li>
              <li>
                <strong>Delete it and withdraw consent:</strong> menu under your picture → <strong>Delete account</strong>.
              </li>
              <li>
                <strong>Complain:</strong> write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We reply within 7 days and resolve within 30. If you’re not satisfied,
                you can complain to the Data Protection Board of India.
              </li>
              <li>
                <strong>Nominate someone</strong> to use these rights if you die or can’t: email us their name.
              </li>
            </ul>

            <h2>Children</h2>
            <p>You must be 18 or older to sign in. Anyone can browse prices without an account.</p>

            <h2>Changes</h2>
            <p>
              If this policy changes in a way that matters, we’ll show a notice when you next visit and ask you to agree again before saving anything. See also our{' '}
              <Link to="/terms">Terms of Service</Link> and <Link to="/cookies">Cookie Policy</Link>.
            </p>
          </div>
        </section>
        <aside className="card span2" aria-labelledby="short-h" style={{ alignSelf: 'start' }}>
          <h2 id="short-h">In short</h2>
          <ul className="prose" style={{ marginTop: 14 }}>
            <li>Browse without an account; no tracking cookies or ads. Visits are counted anonymously.</li>
            <li>Signing in shares your Google first name and picture. Not your email.</li>
            <li>One cookie keeps you signed in.</li>
            <li>Download or delete everything from the menu under your picture.</li>
            <li>We never sell your data.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}

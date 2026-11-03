import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, TERMS_EFFECTIVE } from '../../shared/policy';

const STORED = [
  { name: 'sid', kind: 'Cookie, essential', purpose: 'Keeps you signed in. Set only when you sign in.', lasts: '30 days, or until you sign out' },
  { name: 'oauth', kind: 'Cookie, essential', purpose: 'Protects the Google sign-in step from being hijacked. Only sent to our sign-in address.', lasts: '10 minutes' },
  { name: 'gaminginr:cookie-notice', kind: 'Browser storage', purpose: 'Remembers that you closed the cookie notice, so it doesn’t keep coming back.', lasts: 'Until you clear your browser data' },
];

export default function Cookies() {
  return (
    <>
      <div className="title-row">
        <div>
          <h1>Cookie Policy</h1>
          <p>Effective {TERMS_EFFECTIVE}</p>
        </div>
      </div>
      <div className="grid6">
        <section className="card span4">
          <div className="prose">
            <h2>Only what the site needs to work</h2>
            <p>
              INRcade sets no advertising, analytics, tracking or social media cookies, and no third party sets cookies through our pages. Everything below is essential, so
              there’s nothing to accept or reject. If you block cookies, browsing still works; only signing in won’t. We count visits with Cloudflare Web Analytics, which sets no cookies; see
              our <Link to="/privacy">Privacy Policy</Link>.
            </p>
          </div>
          <div className="table-wrap">
            <table className="cookie-table">
              <caption className="visually-hidden">Cookies and browser storage used by INRcade</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">What it’s for</th>
                  <th scope="col">How long</th>
                </tr>
              </thead>
              <tbody>
                {STORED.map((c) => (
                  <tr key={c.name}>
                    <td>
                      <code>{c.name}</code>
                    </td>
                    <td>{c.kind}</td>
                    <td>{c.purpose}</td>
                    <td>{c.lasts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="prose" style={{ marginTop: 18 }}>
            <h2>Store pictures and links</h2>
            <p>
              Game pictures load from Steam, Epic Games and Microsoft servers. When you click Buy or Claim you go to that store’s website, and its own cookie policy applies there.
            </p>
            <h2>Questions</h2>
            <p>
              Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. See also our <Link to="/privacy">Privacy Policy</Link> and <Link to="/terms">Terms of Service</Link>.
            </p>
          </div>
        </section>
        <aside className="card span2" aria-labelledby="cookie-short-h" style={{ alignSelf: 'start' }}>
          <h2 id="cookie-short-h">In short</h2>
          <ul className="prose" style={{ marginTop: 14 }}>
            <li>Two essential cookies, both for signing in.</li>
            <li>No ad, analytics or tracking cookies.</li>
            <li>Browsing works with cookies blocked.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}

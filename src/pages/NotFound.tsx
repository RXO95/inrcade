import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <section className="card">
      <div className="empty" style={{ paddingTop: 0 }}>
        <h1>We couldn't find that page</h1>
        <p>The game may not be tracked yet, or the link is mistyped. Search for it above, or start from today's deals.</p>
        <Link to="/deals" className="btn btn-primary">
          See today's deals
        </Link>
      </div>
    </section>
  );
}

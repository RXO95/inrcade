<div align="center">

# INRcade

**PC game prices in Indian rupees, compared across Steam, Epic Games Store, GOG and Microsoft Store, plus every Xbox game sold in India for rupees.**

[**inrcade.in**](https://inrcade.in) · Live since November 2026 · Built and run by one developer

![INRcade home page](docs/screenshots/desktop-home.png)

</div>

> How to run, test and deploy it, and where everything is in the code: [DEVELOPMENT.md](DEVELOPMENT.md).

## The problem

Indian PC gamers pay in rupees, but no store shows you the others. Steam and Epic sell in INR, GOG charges Indian buyers in US dollars, and the Microsoft Store has its own regional prices and PC Game Pass. Price trackers built for the US or Europe show the wrong currency and the wrong deals. INRcade answers one question: **where is this game cheapest for me today, and is now a good time to buy?**

## What it does

- **Compares four stores in rupees.** GOG's dollar prices are converted at the day's exchange rate and marked as estimates.
- **Tracks over 4,000 games automatically.** The catalogue grows by itself from Steam's India top sellers, specials and new releases. Players can also add any Steam game.
- **Keeps a price history** for each game, and marks a price as the lowest recorded once there is enough history to say so.
- **Price alerts and a wishlist.** Players set the price they'd pay and get an alert when a game reaches it or goes free. A public Steam wishlist can be imported in one step.
- **Hot deals:** players upvote deals worth the money, and the page ranks them by upvotes from the last 24 hours. A vote stops counting when the sale ends.
- **Free games:** current and upcoming Epic giveaways, with a countdown.
- **Community:** reviews, threaded comments, and reporting of fake or abusive posts. Three reports hide a post until a moderator reviews it.
- **Discovery:** filters by store, genre, price and PC Game Pass, plus genre pages built from Steam's player tags and Steam review scores on every game.
- **Sign in with Google**, export your data, or delete your account in one step.
- **Works as an app:** responsive design, installable on Android and iOS, with link previews that show the game, its rupee price and its cover when shared on WhatsApp.

| Deals | A game page |
|---|---|
| ![Deals list with filters](docs/screenshots/desktop-deals.png) | ![Game page comparing four stores](docs/screenshots/desktop-game.png) |

![Genre pages built from Steam player tags](docs/screenshots/desktop-genres.png)

<p align="center">
  <img src="docs/screenshots/phone-home.png" alt="Home page on a phone" width="260">
  <img src="docs/screenshots/phone-deals.png" alt="Deals on a phone" width="260">
  <img src="docs/screenshots/phone-game.png" alt="Game page on a phone" width="260">
</p>

## How it's built

The whole product is a single **Cloudflare Worker** that runs on Cloudflare's **free plan**. It serves the site, the API and the scheduled price fetcher.

```mermaid
flowchart LR
  steam["Steam"] -->|"scheduled jobs"| W
  gog["GOG"] -->|"scheduled jobs"| W
  ms["Microsoft Store"] -->|"scheduled jobs"| W
  epic["Epic Games Store"] --> GA["GitHub Action<br/>hourly"]
  GA -->|"trimmed prices"| W["Cloudflare Worker<br/>site, API and fetcher"]
  W <--> D1[("D1 SQL database<br/>games, prices, history, users")]
  W -->|"catalogue snapshot"| KV[("KV store")]
  KV -->|"one read per visit"| B["Browser<br/>React app"]
  W <-->|"API"| B
```

| Layer | Technology |
|---|---|
| Front end | React 18, TypeScript, Vite, React Router, Motion |
| Back end | Cloudflare Workers (TypeScript), cron triggers |
| Data | Cloudflare D1 (SQLite) with 10 migrations, Cloudflare KV |
| Auth | Google OAuth 2.0 with PKCE, HTTP-only session cookies |
| Jobs | Four cron schedules, plus two GitHub Actions workflows |
| Testing | Playwright: 45 scenarios on desktop Chrome, a phone and Safari (135 runs) against a seeded test database |
| Hosting | Cloudflare (custom domain, edge caching, Web Analytics) |

About 7,000 lines of TypeScript across the app, the Worker and shared types.

## Engineering highlights

**Running a 4,000-game catalogue inside free-plan limits.** A Worker on the free plan gets about 10 ms of CPU per request, 50 outgoing requests per scheduled run, and 5 million database rows read a day. To stay inside these:
- The price fetcher is split across four schedules (Steam, GOG, Microsoft and discovery), each doing a small, bounded batch and picking the games checked longest ago.
- Visitors never query the database for the catalogue. The database builds it as JSON with SQLite's JSON functions, so the Worker spends almost no CPU on it, and stores it in KV. Each visit is one KV read.
- Each game's lowest price is updated as prices are written, so building the catalogue never scans price history.

**Finding and fixing a hidden cost spike.** When the catalogue grew, Cloudflare warned that daily database reads were near the 5 million limit, while traffic was low. Analytics broken down by minute showed a single daily job, the PC Game Pass match, reading about 1.7 million rows in one minute: it compared every game with every Game Pass entry. I rewrote it to run the match once and update only games that changed. On a production-sized copy that took it to about 15,000 rows, with the same result as the old query in every test case. I then added indexes for the GOG and Microsoft jobs, cached the sitemap, and rebuilt the catalogue hourly instead of every 30 minutes.

**Working around store APIs.** Epic's storefront feed is 1.7 MB, too much to parse within a Worker's CPU budget. So a GitHub Action fetches and trims it, then posts just the prices to an authenticated endpoint. Games first seen on Epic are matched to Steam by title, so they get Steam's richer price history. GOG prices are converted from US dollars and labelled as estimates.

**Fair community features.** Upvotes count for 24 hours and stop counting once the deal is gone, so the ranking reflects deals still live. Vote counts are cached at Cloudflare's edge for 30 seconds. Posting, voting and adding games are rate-limited per player.

**Security and privacy by default.**
- Every response carries a strict Content Security Policy, HSTS, and anti-framing and MIME-sniffing headers.
- The site sets one essential cookie and no tracking cookies.
- Players can download their data or delete their account, which also deletes their reviews, comments and votes.

**Built to be found.** The Worker serves each game page with its own title, description, rupee price and cover image, for search engines and link previews. An auto-generated sitemap lists every priced game and genre.

## About

Designed, built and operated by **Rakshit Kumar**: product, design, front end, back end, data pipeline and deployment.

Questions, or want a walkthrough of the code? Email [rakshitkumar.dev@gmail.com](mailto:rakshitkumar.dev@gmail.com).

© 2026 Rakshit Kumar. All rights reserved. You're welcome to read and learn from this code; please ask before reusing it.

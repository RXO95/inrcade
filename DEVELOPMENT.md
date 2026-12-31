# Developing INRcade

How the code works, and how to run, test and deploy it. For what the project is, see the [README](README.md).

One Cloudflare Worker does everything, on the free plan:
- serves the React site (`src/`) as static files
- answers the API (`worker/`), with data in a D1 database (`migrations/`)
- runs the price fetcher every 30 minutes (`worker/refresh.ts`)

## Where prices come from

| Store | What we get | How |
|---|---|---|
| Steam | INR price and regular price for every tracked game; new games from Steam's India specials and its top 3,000 sellers in India | `appdetails?cc=in`, `featuredcategories?cc=in`, store search (`filter=topsellers`) |
| GOG | Price for games sold on GOG, found by exact title | `catalog.gog.com` with `countryCode=IN`. GOG charges Indian buyers in **USD**, so the site shows the dollar price and a rupee estimate marked ≈, at the day's rate from open.er-api.com |
| Epic | INR prices for the ~150–350 games Epic is featuring (sales, top sellers, new releases), with sale end dates; free giveaways | Epic's public storefront feed and free-games feed for India. Its store search is bot-protected and is not used. The storefront feed is 1.7 MB, so a GitHub Action fetches it and posts the prices to the Worker (`scripts/epic-feed.mjs`) |
| Microsoft Store | INR prices for the PC version, with sale end dates, found by exact title | Microsoft's public store catalogue for India (`displaycatalog.mp.microsoft.com`) |
| Steam details | Developer, year, cover, the tags genre pages use, and the share of positive Steam reviews (shown in Steam's own words: Very Positive, Mixed…), 100 games a request, refreshed weekly | Steam's store browse API (`IStoreBrowseService/GetItems`); its `appreviews` endpoint redirects servers away |
| Steam wishlists | The games on a player's public Steam wishlist, when they import it | `IWishlistService/GetWishlist`; a custom profile name is turned into a Steam id from the profile's XML |
| Xbox | INR prices for the console version, from the same lookup. Stored on the game (`xbox_*` columns), never in `offers`, so it can't become a PC best price | The same catalogue. Prices only subscribers get are left out |
| All Xbox games | Every game Xbox sells in India for rupees (about 15,000), checked twice a day at most, for `/xbox` and search. In a table of its own, `xbox_games`; the ones we also have for PC link to that page. Editions are left out when the game itself is listed, and free games aren't listed | Product ids from Xbox's sitemap for India, prices from the same catalogue |
| Trailers and screenshots | Asked of the store when a game page opens and kept at Cloudflare's edge for a day; only addresses are handled, nothing is stored. Up to 3 trailers (HLS) and 12 screenshots, without those Steam marks as not for all ages | Steam's `GetItems`, then Microsoft's catalogue. Most Xbox trailers listed there are on a server that no longer has them, so those are left out and the page links to a YouTube search instead |
| PC Game Pass | Which games are included with PC Game Pass in India, refreshed daily | The "All PC Games" list from `catalog.gamepass.com/sigls`, matched to the Microsoft Store ids of each game and its editions |

An Epic or Microsoft sale price is replaced by the regular price once its end date passes without the store confirming a price since; an Epic discount with no end date is too, once the feed hasn't listed the game for 36 hours. History starts the day the fetcher first runs. "Lowest recorded" flags appear once a game has 30 days of history. Each game's chart follows its *home store*: Steam, or Epic for games we only know from Epic. An Epic price not seen in the feed for 10 days is hidden, and one older than a day and a half says "price as of". Games first seen on Epic are looked up on Steam; when they're found there, Steam becomes their home store.

IsThereAnyDeal's API would add more stores, but its terms forbid sites that compete with it, which a price-comparison site does.

The catalogue grows three ways: the fetcher works down Steam's India top sellers (400 places every 2 hours, to the top 3,000, then starts again) and picks up its specials and new releases; signed-in players can add any Steam game from search (20 a day each); and importing a Steam wishlist adds its games (200 new ones an import). Free-to-play games, soundtracks and DLC are refused, because there's no game price to track. The fetcher stops adding games at 4,000.

Visits don't query the database for the catalogue: after each Steam and discovery run, D1 writes the whole catalogue as JSON with its JSON functions (so it costs the Worker almost no CPU), and the Worker keeps it in a KV namespace (`CATALOG`), which each visit streams; Cloudflare compresses it on the way out. Each game's lowest price is kept on the game as prices are written, so building the catalogue never scans price history.

## What players can do

- Compare Steam and GOG prices in rupees, with a Steam price history chart
- See each game's Steam rating and whether it's included with PC Game Pass
- Filter deals by store, genre, price ceiling or Game Pass, and sort by discount, sale ending soonest, price, rating or name; sales ending within three days say so in the list
- Upvote a deal that's worth the money: **Hot deals** (`/hot-deals`, and a card on the home page) ranks games by upvotes from the last 24 hours. A vote stops counting after a day, or once the best price is more than 5% above what it was when the player voted (the sale ended). Signed-in players only, 60 votes an hour; counts are cached at Cloudflare's edge for 30 seconds, and votes are deleted after 30 days
- Browse genre pages (`/genres`, `/genre/horror` …) built from Steam's player tags, each with its own search title and description
- Import a public Steam wishlist into their INRcade wishlist, with price alerts on
- Keep a wishlist with target prices, and get alerts on the bell and Alerts page when a price is reached or a game goes free
- Review games (one review each, editable) and discuss them in threaded comments
- Delete their own reviews and comments, or their whole account (menu under their picture)
- Report a review or comment as fake, spam or abusive; three reports hide it until a moderator keeps or removes it at `/moderation`
- Share a game: links show the game, its rupee price and cover in WhatsApp and other apps
- Install the site as an app on Android or iOS (Add to Home Screen)

## Run it locally

```bash
npm install
npm run db:migrate      # creates the local D1 database with the starting 24 games
npm run dev             # site on http://localhost:5173, Worker on :8787
npm run refresh         # in another terminal: fetch real prices now
```

Locally, **Sign in** logs you in as "Dev player" without Google (`DEV_LOGIN=1` in `.dev.vars`). Production never has this switch.

```bash
npm test                # Playwright, desktop and phone, on a throwaway database (tests/fixtures.sql)
```

## Deploy free on Cloudflare

1. **Log in:** `npx wrangler login`
2. **Create the database:** `npx wrangler d1 create gaminginr`, then paste the printed `database_id` into `wrangler.jsonc`.
3. **Create the tables:** `npm run db:migrate:remote`
4. **Deploy:** `npm run deploy`. The first deploy creates the `CATALOG` KV namespace and writes its id into `wrangler.jsonc`. The live site is **https://inrcade.in**: the domain is a zone in the same Cloudflare account, and `routes` in `wrangler.jsonc` attaches it (and www) to the Worker. `APP_URL` must match; any other address (www, `gaminginr.<you>.workers.dev`) redirects there. Without a domain, remove `routes` and set `APP_URL` to the workers.dev address the deploy prints.
5. **Google sign-in:**
   - In Google Cloud Console, go to APIs & Services, then Credentials.
   - Create an OAuth client ID of type *Web application*.
   - Add the authorised redirect URI `https://<your address>/api/auth/google/callback`.
   - Configure the OAuth consent screen (External, with the app name and your email).
   - Then run:
     ```bash
     npx wrangler secret put GOOGLE_CLIENT_ID
     npx wrangler secret put GOOGLE_CLIENT_SECRET
     ```
   Until these are set, the site works for browsing, and Sign in tells people it isn't switched on yet.
6. **Prices:** the cron fills Steam, GOG and Microsoft prices within 30 minutes. Watch it with `npx wrangler tail`.
7. **Epic prices:**
   - Make up a long random secret and give it to the Worker: `npx wrangler secret put INGEST_SECRET`.
   - Push this folder to a GitHub repository.
   - Under Settings → Secrets and variables → Actions, add `INRCADE_URL` (your address) and `INGEST_SECRET` (the same value).
   - The *Epic prices* workflow is scheduled hourly (GitHub skips some scheduled runs when busy). Run it once by hand from the Actions tab.

   Locally: `INRCADE_URL=http://localhost:8787 INGEST_SECRET=local-dev-ingest-secret node scripts/epic-feed.mjs`

   The *Xbox prices* workflow uses the same two secrets and runs twice a day. Run it once by hand too: `/xbox` is empty until then. Locally, use `scripts/xbox-list.mjs` the same way (Node 24, about two minutes).
8. **Moderators:**
   - Sign in on the live site.
   - From the menu under your picture, choose **Download my data**, and copy `googleAccountId` from the file.
   - Run `npx wrangler secret put MODERATORS` and paste it. To add several moderators, separate their IDs with commas.

   **Moderation** then appears in your account menu. Everyone else gets a 404 there. Locally, "Dev player" is a moderator (`.dev.vars`).

**Visit counts:** in the Cloudflare dashboard, open Analytics & Logs → Web Analytics → Add a site, enter the domain, and choose automatic setup. Cloudflare then adds its cookieless beacon to every page itself; the Content Security Policy in `worker/secure.ts` allows it.

Every response also gets security headers from `worker/secure.ts`: a Content Security Policy, HSTS, and protection against framing and MIME sniffing. A new script, font or API host has to be added to that policy, or browsers will block it.

Search engines find the site through `/robots.txt` and `/sitemap.xml`, which lists every priced game. Once it is live, add the site in Google Search Console and submit the sitemap.

Free-plan limits that matter: 100,000 Worker requests a day (bundled scripts, styles and fonts are free; page loads and API calls count), 5 GB in D1 with 5 million rows read and 100,000 written a day, 1,000 KV writes a day (the catalogue is saved about 30 times a day), and 50 outgoing requests and about 10 ms of CPU per run. The fetcher is split across four schedules to stay inside them: Steam prices, GOG lookups and Microsoft lookups each every 30 minutes, and discovery (new games, Steam lookups for Epic games, Epic giveaways) every 2 hours. GitHub Actions is free for this: about 4 minutes a day. Rows read is the tightest limit: the catalogue is saved hourly rather than every 30 minutes because each save reads about 6 rows a game, and any query that scans `games` runs up the count, so check `npx wrangler d1 info gaminginr` after adding one.

**Before you submit the Google consent screen:** set `CONTACT_EMAIL` in `shared/policy.ts` to an inbox you read. The privacy page shows it, and Google asks for a privacy policy URL: use `https://<your address>/privacy`.

## Where things are

| | |
|---|---|
| `worker/index.ts` | Routes, and the cron entry point |
| `worker/api.ts` | Catalogue, history, wishlist, prefs, alerts, reviews, comments |
| `worker/auth.ts` | Google sign-in (OAuth with PKCE) and cookie sessions |
| `worker/meta.ts` | What search engines and link previews get: each page's title, content and structured data as HTML, real 404s, sitemap.xml and robots.txt |
| `worker/lists.ts` | Short lists of deals and genres for those pages, saved to KV every two hours |
| `shared/search.ts` | How search matches what people type: initials, numbers, nicknames (`NICKNAMES`, add new ones there) and typos |
| `shared/pages.ts` | Titles and descriptions for every page. A new page must be added here, or its address answers 404 |
| `worker/moderation.ts` | Reported posts queue: keep or remove (moderators only) |
| `worker/ingest.ts`, `scripts/epic-feed.mjs`, `.github/workflows/epic-prices.yml` | Epic prices: fetched by the Action, posted to the Worker |
| `worker/xbox.ts`, `scripts/xbox-list.mjs`, `shared/microsoft.ts`, `.github/workflows/xbox-prices.yml` | The list of every Xbox game: built by the Action, stored and served by the Worker, shown by `src/pages/Xbox.tsx` |
| `worker/media.ts`, `src/components/Gallery.tsx` | Trailers and screenshots on game pages. hls.js is fetched only when someone plays a trailer; it starts at 1080p (720p on phones) and gives the quality menu |
| `worker/fetchers/sources.ts` | Steam, GOG, Microsoft, Epic giveaways and exchange-rate calls |
| `worker/refresh.ts` | What one fetcher run does, kept inside free-plan limits |
| `shared/types.ts` | API shapes, used by both sides |
| `shared/genres.ts` | Genre pages and the Steam tags behind them |
| `worker/secure.ts` | Security headers on every response |
| `src/lib/catalog.ts`, `src/lib/store.ts` | The site's data and session layers |
| `PRODUCT.md` | Product brief used by the impeccable design skill |

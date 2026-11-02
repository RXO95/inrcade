# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: Vite + React + TypeScript, built as a static single-page app so it deploys free on Cloudflare Pages. Motion library for animation. Playwright for end-to-end tests. Chosen because the site is interactive (filters, wishlist, reviews, charts) and needs no server for the first version.

## Users

PC gamers in India who buy games online and want to pay as little as possible in rupees. They check before buying a specific game, browse current sales, and want to know the moment a game they want gets cheap or goes free.

## Product Purpose

INRcade compares PC game prices across stores in Indian rupees, shows each game's price history, and alerts people to free giveaways and drops below a target price. Success is a visitor finding the cheapest legitimate INR price for a game in seconds, and coming back because their wishlist told them when to buy.

## Positioning

Built for Indian regional pricing first: every price is the store's INR price (not a converted USD figure), so the comparison matches what an Indian buyer actually pays at checkout.

## Operating Context

- Stores in v1: PC only (Steam, Epic Games Store, GOG, and key sellers).
- People often check on a phone, mid-sale, before buying.
- Sale seasons drive visits (Steam seasonal sales, Epic weekly free games).

## Capabilities and Constraints

- Runs as one Cloudflare Worker on the free plan: static site, API, D1 database, and a price fetcher every 30 minutes.
- Steam: real INR prices. Epic: INR prices for the games in its public storefront feed (fetched by a GitHub Action), plus giveaways; its store search is bot-protected and not used. Microsoft Store: INR prices for PC versions. GOG: charges India in USD, shown as a rupee estimate marked ≈.
- IsThereAnyDeal's API is off-limits: its terms forbid competing price-comparison sites.
- Sign-in with Google. Wishlist, target prices, free-game alerts, reviews (one per person per game) and threaded comments are saved to the account.
- Alerts are shown on the site only (bell and Alerts page); no email or push yet.
- Price history starts when the fetcher first runs; "lowest recorded" claims need 30 days of history.

## Brand Commitments

- Name: INRcade (INR + arcade), at inrcade.in. Earlier working name: GamingINR.
- Typeface: Anek Latin by Ek Type, an Indian type foundry, chosen over the generic Inter for an India-first identity. Its ₹ glyph is drawn in the face.

## Evidence on Hand

- Real prices from Steam and GOG, and real Epic giveaways, fetched by the Worker.
- No real user reviews, testimonials, press or user counts exist. Do not fabricate any; reviews start empty.
- Game cover art: Steam's public capsule images by app ID, used to identify the game.

## Product Principles

1. The rupee price is the headline. Every screen leads with what it costs in INR and where.
2. Honest numbers: lowest-ever prices and discounts come from the history shown, never invented.
3. Fast on a phone during a sale: the answer is readable without scrolling.
4. The wishlist is the reason to return: alerts and target prices are first-class, not buried.

## Accessibility & Inclusion

Target WCAG 2.2 AA. Respect reduced motion. Prices use Indian digit grouping (₹1,23,456).

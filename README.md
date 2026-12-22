# Boxit.pk

The new Boxit website — Pakistan's first plantable seed-paper & sustainable-packaging maker. Rebuilt from a brochure-style catalogue into a **conversion funnel**: buyer-segmented landing pages, a paid (refundable) sample-kit entry offer, WhatsApp-first CTAs, transparent MOQ/pricing/timeline, proof via case studies, a guided packaging-fit quiz, full SEO + structured data, channel UTM tracking, and lightweight e-commerce for ready-made items.

## Stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript**
- **Tailwind CSS v4** + **shadcn/ui** (base-ui primitives)
- **Python** automation layer in `scripts/`
- Analytics: **GA4 + Meta Pixel** with key events and **first-touch UTM attribution**

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in what you have (all optional in dev)
npm run dev                  # http://localhost:3000
npm run build                # production build
npm run lint
npm test                     # pricing, MOQ, order and sign-in tests
```

## Deployment

Merging to `main` builds and restarts the site on the VPS automatically. See
[DEPLOY.md](DEPLOY.md) for the one-time secret setup and how to roll back.

## Environment

See `.env.example`. Everything is optional in development:
- `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_FB_PIXEL_ID` — analytics (no-op if unset)
- `RESEND_API_KEY`, `LEADS_NOTIFY_EMAIL` — email notifications for leads
- `NEXT_PUBLIC_SANITY_*` — optional CMS (local content is the default)
- `COMMERCE_ENABLED`, `COD_ENABLED`, `ORDER_LINK_SECRET`, `ORDERS_NOTIFY_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` — online orders (server-only; see DEPLOY.md)

## Structure

```
src/
  app/                 # routes (home, segments, products, sample-kit, quote, work, blog, legal, api)
  components/          # UI: header/footer, cart, forms, sections, product card, analytics, json-ld
  content/             # typed content (products, categories, segments, faqs, case studies, pricing, blog)
  lib/                 # site config, content access, tracking, utm, format
scripts/               # Python: utm_links.py (channel links), optimize_seo.py (90-day SEO run)
```

## Content & the optimization workflow

Content lives in `src/content/*` as typed objects, each with **SEO fields** (`seoTitle`, `metaDescription`, `keywords`). The access layer (`src/lib/content.ts`) is the single seam — swapping to Sanity later means changing only that file. Editing an item's SEO fields re-renders its page metadata and JSON-LD with no other code change. `scripts/optimize_seo.py` drafts improved SEO copy (AI-assisted via the Claude API) for human review — the recurring ~90-day optimization cadence.

## Marketing attribution (UTMs)

`scripts/utm_links.py` generates a tagged-link sheet for every channel (Meta/IG ads, IG bio, WhatsApp, email, QR, partners). On landing, the site captures first-touch UTM/click-IDs (`src/lib/utm.ts`) and attaches them to **every lead**, plus forwards campaigns to GA4.

## Commerce

- **Quote-first.** Every product routes to **Request a quote**, WhatsApp or the cost estimator. The "quote list" (context + localStorage, `src/components/cart/`) collects items so a visitor can send several at once from `/quote`.
- **Limited online ordering (off by default).** Products with `orderable: true` (the sample kit and bulk seed sheets) can also be added to the cart and bought with Cash on Delivery, but only when `COMMERCE_ENABLED=true`, `ORDER_LINK_SECRET` is set and the server's `commerce.json` prices them. Otherwise the site is quote-only, as before. Setup, settings and backups: [DEPLOY.md → Online orders](DEPLOY.md#online-orders).
- Prices, minimum quantities, delivery charges and COD rules come only from the server's settings file and are re-checked on every request; nothing the browser sends is trusted. `price`/`variants` in `src/content/products.ts` are internal reference rates only and are never charged.
- Code: `src/lib/commerce/` (settings, pricing, orders), `src/lib/db.ts` (SQLite), `src/app/api/{commerce,orders,admin}/`, `/checkout`, `/order/[number]`, `/admin`. Tests: `npm test`.

## Before launch (open items)

Real prices/MOQs/timelines, WhatsApp number, product photography, and (optionally) a Sanity project. See the build plan for the full list.

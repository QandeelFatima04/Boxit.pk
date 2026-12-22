// Content model. Mirrors the planned Sanity schema 1:1 so migration is trivial.
// Every editable document carries SEO fields ("backend elements") so non-technical
// staff can run the recurring optimization workflow without code changes.

export type Seo = {
  /** Optional override; falls back to the document title. */
  seoTitle?: string;
  metaDescription?: string;
  keywords?: string[];
  ogImage?: string;
};

export type SegmentSlug =
  | "csr-corporate-gifts"
  | "weddings-events"
  | "plantable-brand-materials"
  | "seed-paper-stock";

/**
 * A buyable size option for products priced per unit rather than as a flat SKU
 * (seed paper sheets: the buyer picks a sheet size and a sheet count).
 * Prices come from the production pricing sheet — see content/estimator.ts.
 */
export type ProductVariant = {
  key: string;
  /** Shown in the size picker, e.g. `9" × 12"`. */
  label: string;
  /** PKR per single unit (per sheet), before quantity. */
  price: number;
  /** Least sellable quantity for this size. */
  minQty: number;
  /** Optional short helper text under the option. */
  hint?: string;
};

export type Product = {
  slug: string;
  name: string;
  /** Short marketing line shown on cards. */
  tagline: string;
  description: string;
  category: string; // category slug
  segments: SegmentSlug[];
  image?: string;
  /** Extra images shown as a thumbnail gallery on the product card (main image first). */
  gallery?: string[];
  /** "tall" gives this card a portrait image frame (so full portrait photos fill it without side bars). */
  imageFrame?: "tall";
  /** Fixed-price productized item → purchasable. Otherwise → request a quote. */
  purchasable: boolean;
  /**
   * Can be bought online through the cart and checkout. This is the only flag
   * the order API trusts, and only together with a price in the server's
   * commerce settings file (see lib/commerce/config.ts). Everything else keeps
   * its Request a Quote flow.
   */
  orderable?: boolean;
  price?: number; // PKR, required when purchasable *unless* variants are used
  /**
   * Size options priced per unit. When present, `price` is not used — the line
   * total is variant.price × qty, and the buyer must pick a size before adding
   * to the cart.
   */
  variants?: ProductVariant[];
  /** What a quantity counts, for variant products ("sheets", "bags"…). */
  unitNoun?: string;
  moq?: string; // e.g. "300 A4 sheets"
  leadTime?: string; // e.g. "5–7 working days"
  features?: string[];
  seo?: Seo;
  featured?: boolean;
};

export type Category = {
  slug: string;
  name: string;
  description: string;
  image?: string;
  seo?: Seo;
};

export type PricingTier = {
  name: string;
  positioning: string;
  bestFor: string;
  priceHint: string; // we don't expose fixed SKU prices — these are frames
  includes: string[];
  cta: { label: string; href: string };
  highlight?: boolean;
};

export type CaseStudy = {
  slug: string;
  client: string;
  clientType: string;
  segment: SegmentSlug;
  product: string;
  quantity: string;
  purpose: string;
  result: string;
  quote?: { text: string; author: string };
  image?: string;
  /** Extra related images shown as a small gallery on the case-study tile. */
  gallery?: string[];
  logo?: string;
  seo?: Seo;
};

export type Faq = {
  question: string;
  answer: string;
  category: "Product" | "Printing" | "Ordering" | "Logistics" | "Company";
};

export type SegmentPage = {
  slug: SegmentSlug;
  label: string;
  audience: string;
  heroHeadline: string;
  heroSub: string;
  /** Landing image shown in the hero, relevant to the segment. */
  heroImage: string;
  /** Alt text for the hero image. */
  heroImageAlt: string;
  /** Related images shown as an auto-advancing gallery on the segment tile. */
  gallery?: string[];
  pains: string[];
  offer: string;
  hook: string;
  productSlugs: string[];
  startingFrom: string;
  moq: string;
  leadTime: string;
  cta: { label: string; whatsappText: string };
  seo?: Seo;
};

export type BlogPost = {
  slug: string;
  title: string;
  excerpt: string;
  date: string; // ISO
  author: string;
  tags: string[];
  /** Markdown-ish body: `##`/`###`, `-`/`1.` lists, tables, bold, italic, links.
   *  Rendered by components/post-body.tsx. */
  body: string;
  cover?: string;
  seo?: Seo;
};

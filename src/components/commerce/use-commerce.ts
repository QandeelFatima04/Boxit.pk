"use client";

import { useEffect, useState } from "react";
import type { CatalogResponse } from "@/app/api/commerce/catalog/route";
import type { PriceResult } from "@/lib/commerce/pricing";
import type { CartItem } from "@/components/cart/cart-context";

// Fetched once per page load and shared by every component that asks.
let catalogPromise: Promise<CatalogResponse> | null = null;

function fetchCatalog(): Promise<CatalogResponse> {
  catalogPromise ??= fetch("/api/commerce/catalog", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<CatalogResponse>) : { enabled: false as const }))
    .catch(() => {
      catalogPromise = null; // try again next time
      return { enabled: false as const };
    });
  return catalogPromise;
}

/**
 * The live catalog, or null while loading (or while `active` is false, so
 * components that only sometimes need it don't fetch on every page).
 * `{ enabled: false }` means quote-only.
 */
export function useCatalog(active = true): CatalogResponse | null {
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    fetchCatalog().then((c) => alive && setCatalog(c));
    return () => {
      alive = false;
    };
  }, [active]);
  return active ? catalog : null;
}

export type Offer = Extract<CatalogResponse, { enabled: true }>["offers"][string];
export type Option = Offer["options"][number];

/** The priced option for a cart line, or null when it can't be ordered right now. */
export function optionFor(catalog: CatalogResponse | null, item: Pick<CartItem, "slug" | "variant">) {
  if (!catalog?.enabled) return null;
  const offer = catalog.offers[item.slug];
  return offer?.options.find((o) => o.key === (item.variant ?? null)) ?? null;
}

/** Lowest price per unit, for "from Rs X / sheet" labels. */
export function fromPrice(offer: Offer) {
  return Math.min(...offer.options.map((o) => o.unitPrice));
}

/**
 * Server-calculated totals for the order lines (and, once chosen, city and
 * payment method). Re-asked shortly after anything changes.
 */
export function useServerQuote(
  items: CartItem[],
  opts: { city?: string; paymentMethod?: "cod" | null; enabled?: boolean } = {},
): { quote: PriceResult | null; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ quote: PriceResult | null; loading: boolean; error: string | null }>({
    quote: null,
    loading: false,
    error: null,
  });
  const payload = JSON.stringify({
    items: items.map((i) => ({ slug: i.slug, variant: i.variant ?? null, qty: i.qty })),
    city: opts.city ?? null,
    paymentMethod: opts.paymentMethod ?? null,
  });
  const enabled = opts.enabled ?? true;

  useEffect(() => {
    if (!enabled || items.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ quote: null, loading: false, error: null });
      return;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true }));
    const t = setTimeout(() => {
      fetch("/api/commerce/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: ctrl.signal,
      })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw new Error(data?.error ?? "We couldn't work out your total.");
          setState({ quote: data as PriceResult, loading: false, error: null });
        })
        .catch((err: Error) => {
          if (err.name === "AbortError") return;
          setState({ quote: null, loading: false, error: err.message || "We couldn't work out your total." });
        });
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // `payload` captures everything the request depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, enabled]);

  return state;
}

export const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

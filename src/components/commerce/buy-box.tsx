"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Info, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCart } from "@/components/cart/cart-context";
import { cn } from "@/lib/utils";
import { QtyInput } from "./qty-input";
import { fromPrice, rs, useCatalog, type Offer } from "./use-commerce";

type ProductRef = { slug: string; name: string; image?: string };

/**
 * The price label next to a product's name. Shows the online price when the
 * product can be bought online, otherwise whatever the page showed before.
 */
export function PriceLabel({
  slug,
  fallback,
  className,
}: {
  slug: string;
  fallback: React.ReactNode;
  className?: string;
}) {
  const catalog = useCatalog();
  const offer = catalog?.enabled ? catalog.offers[slug] : undefined;
  if (!offer) return <>{fallback}</>;
  const singular = offer.unitNoun.replace(/s$/, "");
  const price = fromPrice(offer);
  return (
    <span className={className}>
      {offer.options.length > 1 ? "From " : ""}
      {rs(price)}
      {offer.unitNoun !== "kits" && offer.unitNoun !== "units" ? ` per ${singular}` : ""}
    </span>
  );
}

/**
 * Size, quantity and Add to Cart for products sold online. Renders `fallback`
 * (the page's existing quote buttons) while loading, when ordering is off, or
 * when this product isn't priced — so nothing changes until it's switched on.
 */
export function BuyBox({
  product,
  fallback,
  secondary,
}: {
  product: ProductRef;
  fallback: React.ReactNode;
  /** Smaller actions shown under Add to Cart (Request a quote, WhatsApp). */
  secondary?: React.ReactNode;
}) {
  const catalog = useCatalog();
  const offer = catalog?.enabled ? catalog.offers[product.slug] : undefined;
  if (!offer) return <>{fallback}</>;
  return <BuyControls key={offer.slug} product={product} offer={offer} secondary={secondary} />;
}

function BuyControls({
  product,
  offer,
  secondary,
}: {
  product: ProductRef;
  offer: Offer;
  secondary?: React.ReactNode;
}) {
  const { add } = useCart();
  const uid = useId();
  const [variantKey, setVariantKey] = useState<string | null>(offer.hasVariants ? null : offer.options[0].key);
  const option = offer.options.find((o) => o.key === variantKey) ?? null;
  // Before a size is picked, show the strictest minimum so the hint is never too low.
  const minQty = option?.minQty ?? Math.min(...offer.options.map((o) => o.minQty));
  const [qty, setQty] = useState(minQty);
  const [showSizeError, setShowSizeError] = useState(false);
  const unit = offer.unitNoun;

  function choose(key: string | null) {
    const next = offer.options.find((o) => o.key === key)!;
    setVariantKey(key);
    setShowSizeError(false);
    setQty((q) => Math.min(Math.max(q, next.minQty), next.maxQty ?? Infinity));
  }

  function addToCart() {
    if (!option) {
      setShowSizeError(true);
      document.getElementById(`${uid}-sizes`)?.focus();
      return;
    }
    add(
      {
        kind: "order",
        slug: product.slug,
        name: product.name,
        image: product.image,
        variant: option.key ?? undefined,
        variantLabel: option.label ?? undefined,
        minQty: option.minQty,
        maxQty: option.maxQty,
        unitNoun: unit,
      },
      qty,
    );
    toast.success(`${product.name} added to your cart`);
  }

  return (
    <div className="mt-6 space-y-5 rounded-2xl border bg-card p-5 sm:p-6">
      {offer.hasVariants && (
        <fieldset>
          <legend className="text-sm font-semibold">Choose a size</legend>
          <div
            id={`${uid}-sizes`}
            tabIndex={-1}
            role="radiogroup"
            aria-invalid={showSizeError || undefined}
            aria-describedby={showSizeError ? `${uid}-size-error` : undefined}
            className="mt-2 grid gap-2 outline-none sm:grid-cols-2"
          >
            {offer.options.map((o) => {
              const selected = o.key === variantKey;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => choose(o.key)}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-left transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected ? "border-brand bg-brand/5 ring-1 ring-brand" : "hover:border-brand/50",
                  )}
                >
                  <span className="block font-semibold">{o.label}</span>
                  <span className="block text-sm text-muted-foreground">
                    {rs(o.unitPrice)} per {unit.replace(/s$/, "")}
                  </span>
                </button>
              );
            })}
          </div>
          {showSizeError && (
            <p id={`${uid}-size-error`} className="mt-2 text-sm text-destructive">
              Please choose a size first.
            </p>
          )}
        </fieldset>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`${uid}-qty`} className="text-sm font-semibold">
            Quantity ({unit})
          </label>
          {minQty > 1 && (
            <span
              id={`${uid}-moq`}
              className="inline-flex items-center gap-1.5 rounded-full bg-gold/15 px-3 py-1 text-sm font-semibold text-foreground"
            >
              <Info className="h-4 w-4 text-gold-foreground" aria-hidden />
              Minimum Order: {minQty.toLocaleString("en-PK")} {unit.replace(/^\w/, (c) => c.toUpperCase())}
            </span>
          )}
        </div>
        <div className="mt-2">
          <QtyInput
            id={`${uid}-qty`}
            value={qty}
            onChange={setQty}
            min={minQty}
            max={option?.maxQty}
            unitNoun={unit}
            describedBy={minQty > 1 ? `${uid}-moq` : undefined}
          />
        </div>
        {option?.maxQty && (
          <p className="mt-2 text-xs text-muted-foreground">
            Up to {option.maxQty.toLocaleString("en-PK")} {unit} online. For more,{" "}
            <Link href={`/quote?product=${product.slug}`} className="underline hover:text-brand">
              request a quote
            </Link>
            .
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-2 border-t pt-4" aria-live="polite">
        {option ? (
          <>
            <span className="text-sm text-muted-foreground">
              {qty.toLocaleString("en-PK")} × {rs(option.unitPrice)}
            </span>
            <span className="text-2xl font-bold">{rs(option.unitPrice * qty)}</span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">Choose a size to see your total.</span>
        )}
      </div>

      <Button size="lg" className="w-full" onClick={addToCart}>
        <ShoppingBag className="h-4 w-4" />
        Add to Cart
      </Button>
      <p className="-mt-2 text-center text-xs text-muted-foreground">
        Delivery is calculated at checkout. Pay by Cash on Delivery where available.
      </p>

      {secondary && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:w-full">{secondary}</div>}
    </div>
  );
}

/** On product cards: a Buy link for online products, the existing Add to quote otherwise. */
export function CardBuyAction({ slug, fallback }: { slug: string; fallback: React.ReactNode }) {
  const catalog = useCatalog();
  if (!catalog?.enabled || !catalog.offers[slug]) return <>{fallback}</>;
  return (
    <Button asChild size="sm">
      <Link href={slug === "sample-kit" ? "/sample-kit" : `/products/${slug}`}>
        <ShoppingBag className="h-4 w-4" />
        Buy now
      </Link>
    </Button>
  );
}

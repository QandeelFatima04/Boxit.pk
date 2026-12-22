"use client";

import Image from "next/image";
import Link from "next/link";
import { Loader2, Trash2 } from "lucide-react";
import { useCart, type CartItem } from "@/components/cart/cart-context";
import { QtyInput } from "./qty-input";
import { optionFor, rs, useCatalog, useServerQuote } from "./use-commerce";

/**
 * Order lines with their server-calculated prices. Lines that can't be bought
 * online right now (ordering switched off, price withdrawn) are marked.
 * Minimums and caps come from the live catalog, not from what the browser
 * saved when the item was added.
 */
export function OrderLines({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const { orderItems, setQty, remove } = useCart();
  const catalog = useCatalog();
  const available = orderItems.filter((i) => optionFor(catalog, i));
  const { quote, loading, error } = useServerQuote(available, { enabled: !!catalog?.enabled });

  // Server line totals, matched by product + size.
  const priced = new Map(quote?.lines.map((l) => [`${l.slug}::${l.variant ?? ""}`, l]) ?? []);
  const unavailable = catalog !== null && orderItems.some((i) => !optionFor(catalog, i));
  // The server's message for a line (below minimum, over the cap…), by line id.
  const lineErrors = new Map(
    Object.entries(quote?.lineErrors ?? {}).map(([i, msg]) => [available[Number(i)]?.id, msg]),
  );

  return (
    <div>
      <ul className={compact ? "space-y-4" : "divide-y rounded-2xl border bg-card"}>
        {orderItems.map((item) => (
          <OrderLine
            key={item.id}
            item={item}
            compact={compact}
            catalogLoaded={catalog !== null}
            option={optionFor(catalog, item)}
            serverError={lineErrors.get(item.id)}
            lineTotal={priced.get(`${item.slug}::${item.variant ?? ""}`)?.lineTotal}
            onQty={(q) => setQty(item.id, q)}
            onRemove={() => remove(item.id)}
            onNavigate={onNavigate}
          />
        ))}
      </ul>

      <div className={compact ? "mt-4 space-y-1 border-t pt-4" : "mt-4 space-y-1 px-1"} aria-live="polite">
        <div className="flex items-center justify-between font-semibold">
          <span>Subtotal</span>
          <span className="tabular-nums">
            {loading && !quote ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-label="Calculating" />
            ) : quote ? (
              rs(quote.subtotal)
            ) : (
              "—"
            )}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">Delivery charges are added at checkout, based on your city.</p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {unavailable && (
          <p className="text-sm text-destructive">
            Some items can&apos;t be ordered online right now. Remove them to continue, or request a quote.
          </p>
        )}
      </div>
    </div>
  );
}

/** True when every order line can be bought right now. */
export function useOrderReady() {
  const { orderItems } = useCart();
  const catalog = useCatalog(orderItems.length > 0);
  return catalog?.enabled === true && orderItems.length > 0 && orderItems.every((i) => optionFor(catalog, i));
}

function OrderLine({
  item,
  compact,
  catalogLoaded,
  option,
  serverError,
  lineTotal,
  onQty,
  onRemove,
  onNavigate,
}: {
  item: CartItem;
  compact: boolean;
  catalogLoaded: boolean;
  option: ReturnType<typeof optionFor>;
  serverError?: string;
  lineTotal?: number;
  onQty: (q: number) => void;
  onRemove: () => void;
  onNavigate?: () => void;
}) {
  const unit = item.unitNoun ?? "units";
  const canOrder = !!option;
  const minQty = option?.minQty ?? item.minQty ?? 1;
  const href = item.slug === "sample-kit" ? "/sample-kit" : `/products/${item.slug}`;
  return (
    <li className={compact ? "flex gap-3 border-b pb-4" : "flex gap-4 p-4"}>
      {item.image && (
        <div className={`relative shrink-0 overflow-hidden rounded-lg border bg-secondary ${compact ? "h-16 w-16" : "h-20 w-20"}`}>
          <Image src={item.image} alt="" fill sizes="80px" className="object-cover" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={href} onClick={onNavigate} className="font-medium leading-tight hover:text-brand">
              {item.name}
            </Link>
            {item.variantLabel && <p className="mt-0.5 text-xs text-muted-foreground">Size: {item.variantLabel}</p>}
            {option && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {rs(option.unitPrice)} per {unit.replace(/s$/, "")}
                {minQty > 1 ? ` · Min. ${minQty.toLocaleString("en-PK")} ${unit}` : ""}
              </p>
            )}
            {catalogLoaded && !canOrder && (
              <p className="mt-0.5 text-xs font-medium text-destructive">Not available to order online right now</p>
            )}
          </div>
          <button
            type="button"
            aria-label={`Remove ${item.name}${item.variantLabel ? ` (${item.variantLabel})` : ""}`}
            onClick={onRemove}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <QtyInput
            id={`qty-${item.id}`}
            size="sm"
            value={item.qty}
            onChange={onQty}
            min={minQty}
            max={option?.maxQty ?? item.maxQty}
            unitNoun={unit}
          />
          <span className="text-sm font-semibold tabular-nums">{lineTotal !== undefined ? rs(lineTotal) : ""}</span>
        </div>
        {serverError && <p className="mt-1 text-xs text-destructive">{serverError}</p>}
      </div>
    </li>
  );
}

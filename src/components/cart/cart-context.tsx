"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

/**
 * One cart, two kinds of line:
 * - quote lines (the default, and every line saved before online ordering
 *   existed): items sent to us from /quote for pricing;
 * - order lines (`kind: "order"`): products bought online through /checkout.
 *
 * The browser only ever holds what was chosen (product, size, quantity) plus
 * display text. Prices are fetched from and recalculated by the server.
 */
export type CartItem = {
  /**
   * Line identity. One line per product, size and kind: `slug`, `slug::size`,
   * or `order:slug::size` for order lines.
   */
  id: string;
  slug: string;
  name: string;
  qty: number;
  image?: string;
  kind?: "order";
  /** Size option key, for variant-priced products (e.g. "small"). */
  variant?: string;
  /** Human label for the chosen size, e.g. `9" × 12"`. */
  variantLabel?: string;
  /** Least quantity this line may drop to. */
  minQty?: number;
  /** Most this line may rise to, for order lines with a cap. */
  maxQty?: number | null;
  /** What the quantity counts ("sheets"), for display. */
  unitNoun?: string;
  /** @deprecated never trusted; kept so old saved carts still load. */
  price?: number;
};

/** Build the line key for a product + optional size + kind. */
export function lineId(slug: string, variant?: string, kind?: "order") {
  const base = variant ? `${slug}::${variant}` : slug;
  return kind === "order" ? `order:${base}` : base;
}

type CartContextValue = {
  items: CartItem[];
  /** Lines to buy online. */
  orderItems: CartItem[];
  /** Lines to send for a quote. */
  quoteItems: CartItem[];
  /** Number of lines, shown on the cart icon. */
  count: number;
  /** False until the saved cart has been read from this browser. */
  hydrated: boolean;
  add: (item: Omit<CartItem, "qty" | "id">, qty?: number) => void;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  clearQuote: () => void;
  clearOrder: () => void;
  isOpen: boolean;
  setOpen: (open: boolean) => void;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "boxit_cart";

/** Keep only well-formed lines from storage, which anyone can edit. */
function sanitize(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CartItem[] = [];
  for (const i of raw.slice(0, 50)) {
    if (!i || typeof i !== "object" || typeof i.slug !== "string" || typeof i.name !== "string") continue;
    const qty = Number.isInteger(i.qty) && i.qty > 0 ? Math.min(i.qty, 1_000_000) : 1;
    const kind = i.kind === "order" ? "order" : undefined;
    const variant = typeof i.variant === "string" ? i.variant : undefined;
    out.push({
      ...i,
      kind,
      qty,
      variant,
      id: lineId(i.slug, variant, kind),
    });
  }
  return out;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isOpen, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      // Hydrate cart from storage on mount — the canonical client-only pattern.
      if (raw) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setItems(sanitize(JSON.parse(raw)));
      }
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }, [items, hydrated]);

  // Another tab changed the cart (e.g. checked out): follow it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      try {
        setItems(sanitize(JSON.parse(e.newValue ?? "[]")));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const add = useCallback<CartContextValue["add"]>((item, qty = 1) => {
    const id = lineId(item.slug, item.variant, item.kind);
    setItems((prev) => {
      // Same product in a different size is a separate line, so match on `id`.
      const existing = prev.find((i) => i.id === id);
      if (existing) {
        return prev.map((i) => {
          if (i.id !== id) return i;
          const next = i.qty + qty;
          return { ...i, ...item, id, qty: item.maxQty ? Math.min(next, item.maxQty) : next };
        });
      }
      return [...prev, { ...item, id, qty }];
    });
    setOpen(true);
  }, []);

  const setQty = useCallback<CartContextValue["setQty"]>((id, qty) => {
    setItems((prev) =>
      qty <= 0
        ? prev.filter((i) => i.id !== id)
        : prev.map((i) => {
            if (i.id !== id) return i;
            // Never let a line sit below its MOQ or above its cap — the order
            // API would reject it anyway; this just keeps the cart honest.
            let q = Math.max(Math.floor(qty), i.minQty ?? 1);
            if (i.maxQty) q = Math.min(q, i.maxQty);
            return { ...i, qty: q };
          }),
    );
  }, []);

  const remove = useCallback<CartContextValue["remove"]>((id) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const clear = useCallback(() => setItems([]), []);
  const clearQuote = useCallback(() => setItems((prev) => prev.filter((i) => i.kind === "order")), []);
  const clearOrder = useCallback(() => setItems((prev) => prev.filter((i) => i.kind !== "order")), []);

  const { orderItems, quoteItems } = useMemo(
    () => ({
      orderItems: items.filter((i) => i.kind === "order"),
      quoteItems: items.filter((i) => i.kind !== "order"),
    }),
    [items],
  );

  const value: CartContextValue = {
    items,
    orderItems,
    quoteItems,
    count: items.length,
    hydrated,
    add,
    setQty,
    remove,
    clear,
    clearQuote,
    clearOrder,
    isOpen,
    setOpen,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}

export { formatPKR } from "@/lib/format";

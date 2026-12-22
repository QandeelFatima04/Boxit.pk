"use client";

import Link from "next/link";
import { Minus, Plus, Trash2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { OrderLines, useOrderReady } from "@/components/commerce/order-lines";
import { useCart, type CartItem } from "./cart-context";

export function CartDrawer() {
  const { items, orderItems, quoteItems, isOpen, setOpen, setQty, remove, count } = useCart();
  const orderReady = useOrderReady();
  const close = () => setOpen(false);
  const hasOrder = orderItems.length > 0;

  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      <SheetContent className="flex w-full flex-col sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {hasOrder ? "Your cart" : "Your quote list"} ({count})
          </SheetTitle>
        </SheetHeader>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-muted-foreground">Nothing here yet.</p>
            <p className="text-sm text-muted-foreground">
              Browse products and tap{" "}
              <span className="font-medium text-brand">Add to quote</span>, or{" "}
              <Link
                href="/quote"
                onClick={close}
                className="font-medium text-brand underline"
              >
                request a quote
              </Link>{" "}
              directly.
            </p>
          </div>
        ) : (
          <div className="flex-1 space-y-6 overflow-y-auto px-4">
            {hasOrder && (
              <section aria-labelledby="drawer-buy">
                <h3 id="drawer-buy" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  Buy now
                </h3>
                <OrderLines compact onNavigate={close} />
              </section>
            )}
            {quoteItems.length > 0 && (
              <section aria-labelledby={hasOrder ? "drawer-quote" : undefined}>
                {hasOrder && (
                  <h3 id="drawer-quote" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    Quote list
                  </h3>
                )}
                <div className="space-y-4">
                  {quoteItems.map((item) => (
                    <QuoteLine key={item.id} item={item} setQty={setQty} remove={remove} />
                  ))}
                </div>
                {hasOrder && (
                  <Button asChild variant="outline" className="mt-4 w-full">
                    <Link href="/quote" onClick={close}>
                      Request a quote for these
                    </Link>
                  </Button>
                )}
              </section>
            )}
          </div>
        )}

        {hasOrder ? (
          <SheetFooter className="gap-3">
            {orderReady ? (
              <Button asChild size="lg" className="w-full">
                <Link href="/checkout" onClick={close}>
                  Proceed to Checkout
                </Link>
              </Button>
            ) : (
              <Button size="lg" className="w-full" disabled>
                Proceed to Checkout
              </Button>
            )}
            <Button variant="outline" className="w-full" onClick={close}>
              Continue Shopping
            </Button>
            <Link
              href="/cart"
              onClick={close}
              className="text-center text-sm text-muted-foreground underline hover:text-brand"
            >
              View full cart
            </Link>
          </SheetFooter>
        ) : (
          items.length > 0 && (
            <SheetFooter className="gap-3">
              <p className="text-xs text-muted-foreground">
                We&apos;ll send pricing, minimum order quantity and lead time for
                these items. Nothing is charged now.
              </p>
              <Button asChild size="lg" className="w-full">
                <Link href="/quote" onClick={close}>
                  Request a quote
                </Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link href="/cart" onClick={close}>
                  View quote list
                </Link>
              </Button>
            </SheetFooter>
          )
        )}
      </SheetContent>
    </Sheet>
  );
}

function QuoteLine({
  item,
  setQty,
  remove,
}: {
  item: CartItem;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
}) {
  return (
    <div className="flex gap-3 border-b pb-4">
      <div className="flex-1">
        <p className="font-medium leading-tight">{item.name}</p>
        {item.variantLabel && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {item.variantLabel}
          </p>
        )}
        <p className="mt-0.5 text-sm text-brand">Custom-quoted</p>
        <div className="mt-2 flex items-center gap-2">
          <button
            aria-label="Decrease quantity"
            onClick={() => setQty(item.id, item.qty - 1)}
            className="grid h-7 w-7 place-items-center rounded-md border hover:bg-muted"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-10 text-center text-sm">
            {item.qty.toLocaleString("en-PK")}
          </span>
          <button
            aria-label="Increase quantity"
            onClick={() => setQty(item.id, item.qty + 1)}
            className="grid h-7 w-7 place-items-center rounded-md border hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            aria-label="Remove item"
            onClick={() => remove(item.id)}
            className="ml-auto text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

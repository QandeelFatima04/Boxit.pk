"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Banknote, Loader2, Lock, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCart } from "@/components/cart/cart-context";
import { WhatsAppButton } from "@/components/whatsapp-button";
import type { CustomerInput, FieldErrors } from "@/lib/commerce/customer";
import { cn } from "@/lib/utils";
import { optionFor, rs, useCatalog, useServerQuote } from "./use-commerce";

const KEY_STORAGE = "boxit_checkout_key";

/** One key per checkout attempt, kept across a reload so a retried submit can't create a second order. */
function checkoutKey(): string {
  try {
    const existing = sessionStorage.getItem(KEY_STORAGE);
    if (existing) return existing;
    const key = crypto.randomUUID();
    sessionStorage.setItem(KEY_STORAGE, key);
    return key;
  } catch {
    return crypto.randomUUID();
  }
}
function resetCheckoutKey() {
  try {
    sessionStorage.removeItem(KEY_STORAGE);
  } catch {
    /* ignore */
  }
}

const FIELD_ORDER: (keyof CustomerInput)[] = ["name", "phone", "email", "city", "address", "postalCode", "notes"];

export function CheckoutForm() {
  const router = useRouter();
  const { orderItems, clearOrder, hydrated } = useCart();
  const catalog = useCatalog();
  const [form, setForm] = useState<CustomerInput>({
    name: "",
    phone: "",
    email: "",
    city: "",
    address: "",
    postalCode: "",
    notes: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const website = useRef<HTMLInputElement>(null);

  const enabled = catalog?.enabled === true;
  const codAvailable = enabled && catalog.cod.available;
  const paymentMethod: "cod" | null = codAvailable ? "cod" : null;
  const orderable = orderItems.filter((i) => optionFor(catalog, i));
  const blocked = catalog !== null && orderable.length !== orderItems.length;
  const { quote, loading } = useServerQuote(orderable, {
    city: form.city,
    paymentMethod,
    enabled,
  });

  const set = (k: keyof CustomerInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !paymentMethod) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: checkoutKey(),
          items: orderable.map((i) => ({ slug: i.slug, variant: i.variant ?? null, qty: i.qty })),
          customer: form,
          paymentMethod,
          website: website.current?.value ?? "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        resetCheckoutKey();
        clearOrder();
        router.replace(data.url);
        return;
      }
      // An earlier attempt with this key became an order that differs from this one: start afresh.
      if (res.status === 409) resetCheckoutKey();
      const fieldErrors: FieldErrors = data.fieldErrors ?? {};
      setErrors(fieldErrors);
      setFormError(data.error ?? "We couldn't place your order. Please try again.");
      const first = FIELD_ORDER.find((k) => fieldErrors[k]);
      if (first) document.getElementById(`co-${first}`)?.focus();
      else document.getElementById("co-error")?.focus();
    } catch {
      setFormError("We couldn't reach our server. Check your connection and try again — you won't be charged twice.");
      document.getElementById("co-error")?.focus();
    }
    setSubmitting(false);
  }

  if (!hydrated || catalog === null) {
    return (
      <div className="grid min-h-[40vh] place-items-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading checkout" />
      </div>
    );
  }

  if (!enabled) {
    return (
      <Notice title="Online ordering isn't available right now">
        You can still request a quote or message us on WhatsApp, and we&apos;ll take your order directly.
      </Notice>
    );
  }

  if (orderItems.length === 0) {
    return (
      <Notice title="Your cart is empty">
        Add the sample kit or seed paper sheets to your cart to check out.
      </Notice>
    );
  }

  const cities = catalog.delivery.cities;
  const citySelect = catalog.delivery.flatRate === null;

  const field = (k: keyof CustomerInput) => ({
    id: `co-${k}`,
    name: k,
    value: form[k],
    onChange: set(k),
    "aria-invalid": errors[k] ? true : undefined,
    "aria-describedby": errors[k] ? `co-${k}-error` : undefined,
  });
  const err = (k: keyof CustomerInput) =>
    errors[k] ? (
      <p id={`co-${k}-error`} className="text-sm text-destructive">
        {errors[k]}
      </p>
    ) : null;
  const inputCls = "h-11 text-base";

  const summary = (
    <div className="space-y-3">
      <ul className="space-y-3">
        {orderable.map((i) => {
          const line = quote?.lines.find((l) => l.slug === i.slug && l.variant === (i.variant ?? null));
          const option = optionFor(catalog, i)!;
          return (
            <li key={i.id} className="flex justify-between gap-3 text-sm">
              <span>
                <span className="font-medium">{i.name}</span>
                {i.variantLabel && <span className="text-muted-foreground"> · {i.variantLabel}</span>}
                <span className="block text-muted-foreground">
                  {i.qty.toLocaleString("en-PK")} {i.unitNoun ?? ""} × {rs(option.unitPrice)}
                </span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{line ? rs(line.lineTotal) : "—"}</span>
            </li>
          );
        })}
      </ul>
      <dl className="space-y-1.5 border-t pt-3 text-sm">
        <Row label="Subtotal" value={quote ? rs(quote.subtotal) : "—"} />
        <Row
          label="Delivery"
          value={
            quote?.deliveryFee != null ? (quote.deliveryFee === 0 ? "Free" : rs(quote.deliveryFee)) : form.city ? "—" : "Choose your city"
          }
        />
        {paymentMethod === "cod" && catalog.cod.fee > 0 && <Row label="Cash on Delivery charge" value={rs(catalog.cod.fee)} />}
        <div className="flex items-baseline justify-between border-t pt-2 text-base font-bold">
          <dt>Total payable</dt>
          <dd className="tabular-nums">
            {loading ? <Loader2 className="inline h-4 w-4 animate-spin" aria-label="Calculating" /> : quote?.total != null ? rs(quote.total) : "—"}
          </dd>
        </div>
      </dl>
      {quote && (quote.errors.length > 0 || Object.keys(quote.lineErrors).length > 0) && (
        <ul className="space-y-1 text-sm text-destructive">
          {[...quote.errors, ...Object.values(quote.lineErrors)].map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {catalog.delivery.estimate && (
        <p className="text-xs text-muted-foreground">Delivery: {catalog.delivery.estimate}.</p>
      )}
    </div>
  );

  // Missing or wrong details are reported by the server next to each field, so
  // the button only waits for a cart that can actually be priced.
  const canSubmit =
    !!paymentMethod && !blocked && !submitting && !!quote && Object.keys(quote.lineErrors).length === 0;

  return (
    <form onSubmit={submit} noValidate className="grid gap-8 lg:grid-cols-5 lg:gap-12">
      {/* Summary first on phones (collapsible), beside the form on desktop. */}
      <aside className="lg:order-2 lg:col-span-2">
        <details className="group rounded-2xl border bg-card p-5 lg:hidden" open>
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-brand" /> Order summary
            </span>
            <span className="tabular-nums">{quote?.total != null ? rs(quote.total) : ""}</span>
          </summary>
          <div className="mt-4">{summary}</div>
        </details>
        <div className="hidden rounded-2xl border bg-card p-6 lg:sticky lg:top-24 lg:block">
          <h2 className="mb-4 font-[family-name:var(--font-heading)] text-xl font-bold">Order summary</h2>
          {summary}
        </div>
      </aside>

      <div className="space-y-8 lg:order-1 lg:col-span-3">
        {blocked && (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
            Some items in your cart can&apos;t be ordered online right now.{" "}
            <Link href="/cart" className="font-medium underline">
              Review your cart
            </Link>
            .
          </p>
        )}

        <fieldset className="space-y-4">
          <legend className="font-[family-name:var(--font-heading)] text-xl font-bold">Your details</legend>
          <div className="space-y-1.5">
            <Label htmlFor="co-name">Full name</Label>
            <Input {...field("name")} autoComplete="name" required className={inputCls} />
            {err("name")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="co-phone">Mobile / WhatsApp number</Label>
              <Input
                {...field("phone")}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0300 1234567"
                required
                className={inputCls}
              />
              {err("phone")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-email">
                Email <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input {...field("email")} type="email" autoComplete="email" className={inputCls} />
              {err("email")}
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="font-[family-name:var(--font-heading)] text-xl font-bold">Delivery address</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="co-city">City</Label>
              {citySelect ? (
                <select
                  {...field("city")}
                  required
                  className="h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
                >
                  <option value="">Choose your city…</option>
                  {cities.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <Input {...field("city")} list="co-cities" autoComplete="address-level2" required className={inputCls} />
                  <datalist id="co-cities">
                    {cities.map((c) => (
                      <option key={c.name} value={c.name} />
                    ))}
                  </datalist>
                </>
              )}
              {err("city")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-postalCode">
                Postal code <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input {...field("postalCode")} inputMode="numeric" autoComplete="postal-code" className={inputCls} />
              {err("postalCode")}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="co-address">Complete address</Label>
            <Textarea
              {...field("address")}
              autoComplete="street-address"
              rows={3}
              placeholder="House / office number, street, area"
              required
              className="text-base"
            />
            {err("address")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="co-notes">
              Order notes <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea {...field("notes")} rows={2} placeholder="Anything we should know about delivery" className="text-base" />
            {err("notes")}
          </div>
          {/* Hidden from people; bots that fill every field give themselves away. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label htmlFor="co-website">Website</label>
            <input ref={website} id="co-website" name="website" tabIndex={-1} autoComplete="off" />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="font-[family-name:var(--font-heading)] text-xl font-bold">Payment</legend>
          {codAvailable ? (
            <label className="flex cursor-pointer gap-3 rounded-xl border border-brand bg-brand/5 p-4 ring-1 ring-brand">
              <input type="radio" name="paymentMethod" value="cod" checked readOnly className="mt-1 accent-brand" />
              <span>
                <span className="flex items-center gap-2 font-semibold">
                  <Banknote className="h-4 w-4 text-brand" /> Cash on Delivery
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {quote?.total != null
                    ? `Pay ${rs(quote.total)} in cash when your order arrives.`
                    : "Pay in cash when your order arrives."}
                  {catalog.cod.fee > 0 ? ` Includes a ${rs(catalog.cod.fee)} Cash on Delivery charge.` : ""}
                </span>
              </span>
            </label>
          ) : (
            <p className="rounded-xl border p-4 text-sm text-muted-foreground">
              No payment method is available online right now. Please message us on WhatsApp to place your order.
            </p>
          )}
        </fieldset>

        {formError && (
          <div
            id="co-error"
            tabIndex={-1}
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm outline-none"
          >
            <p>{formError}</p>
            <div className="mt-3">
              <WhatsAppButton source="checkout-error" label="Order on WhatsApp instead" />
            </div>
          </div>
        )}

        <div className="space-y-3">
          <Button type="submit" size="lg" className="w-full" disabled={!canSubmit} aria-disabled={!canSubmit}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Placing your order…
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                {quote?.total != null ? `Place order · ${rs(quote.total)}` : "Place order"}
              </>
            )}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            By placing your order you agree to our{" "}
            <Link href="/terms" className="underline hover:text-brand">
              terms
            </Link>
            . We use your details only to deliver this order.
          </p>
          <Link href="/cart" className="block text-center text-sm text-muted-foreground underline hover:text-brand">
            Back to cart
          </Link>
        </div>
      </div>
    </form>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={cn("mx-auto max-w-xl py-10 text-center")}>
      <h2 className="font-[family-name:var(--font-heading)] text-2xl font-bold">{title}</h2>
      <p className="mt-3 text-muted-foreground">{children}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href="/products">Continue Shopping</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/quote">Request a quote</Link>
        </Button>
      </div>
    </div>
  );
}

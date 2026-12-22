import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Mail, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { orderLinkSecret } from "@/lib/commerce/config";
import { PAYMENT_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/commerce/notify";
import { getOrder, ORDER_NUMBER_RE, verifyOrderAccess } from "@/lib/commerce/orders";
import { getDb } from "@/lib/db";
import { site, whatsappLink } from "@/lib/site";

// A customer's order, shown only with the secret from their order link.
// Without it (or with a wrong one) the page is a plain 404, the same as for an
// order that doesn't exist, so order numbers can't be probed.

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
};

const STATUS_LABEL = {
  pending: "Received — we'll confirm it shortly",
  confirmed: "Confirmed",
  processing: "Being prepared",
  dispatched: "Dispatched",
  delivered: "Delivered",
  cancelled: "Cancelled",
} as const;

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const { number } = await params;
  const { t } = await searchParams;
  const secret = orderLinkSecret();
  if (!secret || !ORDER_NUMBER_RE.test(number) || !verifyOrderAccess(number, t, secret)) notFound();
  const order = getOrder(getDb(), number);
  if (!order) notFound();

  const placed = new Date(order.createdAt).toLocaleString("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  });
  const cod = order.paymentMethod === "cod";

  return (
    <section className="section">
      <div className="container-page max-w-3xl">
        <div className="text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand text-brand-foreground">
            <CheckCircle2 className="h-7 w-7" aria-hidden />
          </div>
          <h1 className="mt-5 font-[family-name:var(--font-heading)] text-3xl font-bold sm:text-4xl">
            {order.status === "cancelled" ? "Order cancelled" : "Thank you for your order"}
          </h1>
          <p className="mt-3 text-muted-foreground">
            Order number{" "}
            <strong className="font-mono text-foreground tracking-wide">{order.orderNumber}</strong> · placed {placed}
          </p>
          {order.email && order.status !== "cancelled" && (
            <p className="mt-1 text-sm text-muted-foreground">A confirmation has been sent to {order.email}.</p>
          )}
          <p className="mt-1 text-sm text-muted-foreground">Bookmark this page to check your order later.</p>
        </div>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          <Panel title="Order status">
            <p className="font-semibold">{STATUS_LABEL[order.status]}</p>
            {order.trackingNumber && (
              <p className="mt-1 text-sm text-muted-foreground">
                Tracking{order.courier ? ` (${order.courier})` : ""}: <span className="font-mono">{order.trackingNumber}</span>
              </p>
            )}
          </Panel>
          <Panel title="Payment">
            <p className="font-semibold">{PAYMENT_LABEL[order.paymentMethod]}</p>
            <p className="mt-1 text-sm text-muted-foreground">{PAYMENT_STATUS_LABEL[order.paymentStatus]}</p>
            {cod && order.paymentStatus === "pending_collection" && order.status !== "cancelled" && (
              <p className="mt-2 rounded-lg bg-gold/15 px-3 py-2 text-sm font-semibold">
                Please keep {rs(order.total)} ready for the courier.
              </p>
            )}
          </Panel>
        </div>

        <Panel title="Order summary" className="mt-6">
          <ul className="divide-y">
            {order.items.map((i) => (
              <li key={`${i.slug}-${i.variant}`} className="flex justify-between gap-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{i.name}</span>
                  {i.variantLabel && <span className="text-muted-foreground"> · {i.variantLabel}</span>}
                  <span className="block text-muted-foreground">
                    {i.qty.toLocaleString("en-PK")} {i.unitNoun} × {rs(i.unitPrice)}
                  </span>
                </span>
                <span className="shrink-0 font-medium tabular-nums">{rs(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-2 space-y-1.5 border-t pt-3 text-sm">
            <Row label="Subtotal" value={rs(order.subtotal)} />
            <Row label="Delivery" value={order.deliveryFee ? rs(order.deliveryFee) : "Free"} />
            {order.codFee > 0 && <Row label="Cash on Delivery charge" value={rs(order.codFee)} />}
            <div className="flex justify-between border-t pt-2 text-base font-bold">
              <dt>Total</dt>
              <dd className="tabular-nums">{rs(order.total)}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Delivery details" className="mt-6">
          <p className="font-medium">{order.customerName}</p>
          <p className="text-sm text-muted-foreground">{order.phone}</p>
          <p className="mt-2 whitespace-pre-line text-sm">{order.address}</p>
          <p className="text-sm">
            {order.city}
            {order.postalCode ? ` ${order.postalCode}` : ""}
          </p>
          {order.notes && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">Notes: {order.notes}</p>}
        </Panel>

        <Panel title="Need help with your order?" className="mt-6">
          <p className="text-sm text-muted-foreground">Quote your order number {order.orderNumber} and we&apos;ll help.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button asChild>
              <a href={whatsappLink(`Hi Boxit, about my order ${order.orderNumber}: `)} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`tel:${site.phoneE164}`}>
                <Phone className="h-4 w-4" /> {site.phoneDisplay}
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`mailto:${site.email}?subject=${encodeURIComponent(`Order ${order.orderNumber}`)}`}>
                <Mail className="h-4 w-4" /> {site.email}
              </a>
            </Button>
          </div>
        </Panel>

        <div className="mt-8 text-center">
          <Button asChild variant="outline">
            <Link href="/products">Continue Shopping</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border bg-card p-5 sm:p-6 ${className ?? ""}`}>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </div>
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

import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderEditor } from "@/components/admin/admin-client";
import { requireAdminPage } from "@/lib/admin/guard";
import { PAYMENT_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/commerce/notify";
import { getOrder, getOrderEvents } from "@/lib/commerce/orders";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });

const FIELD_LABEL: Record<string, string> = {
  created: "Order placed",
  status: "Order status",
  paymentStatus: "Payment status",
  courier: "Courier",
  trackingNumber: "Tracking number",
  internalNotes: "Internal notes",
  codRemittedAmount: "COD amount received",
  codRemittedAt: "COD received on",
  codRemittanceRef: "COD reference",
};

export default async function AdminOrderPage({ params }: { params: Promise<{ number: string }> }) {
  const session = await requireAdminPage();
  const { number } = await params;
  const db = getDb();
  const order = getOrder(db, number);
  if (!order) notFound();
  const events = getOrderEvents(db, order.id);

  return (
    <section className="section">
      <div className="container-page max-w-5xl">
        <Link href="/admin" className="text-sm text-muted-foreground underline hover:text-brand">
          ← All orders
        </Link>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="font-mono text-3xl font-bold">{order.orderNumber}</h1>
          <p className="text-sm text-muted-foreground">Placed {when(order.createdAt)}</p>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-3">
            <Card title="Items">
              <ul className="divide-y">
                {order.items.map((i) => (
                  <li key={`${i.slug}-${i.variant}`} className="flex justify-between gap-4 py-2 text-sm">
                    <span>
                      <span className="font-medium">{i.name}</span>
                      {i.variantLabel && <span className="text-muted-foreground"> · {i.variantLabel}</span>}
                      <span className="block text-muted-foreground">
                        {i.qty.toLocaleString("en-PK")} {i.unitNoun} × {rs(i.unitPrice)}
                      </span>
                    </span>
                    <span className="tabular-nums">{rs(i.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 space-y-1 border-t pt-2 text-sm">
                <Row k="Subtotal" v={rs(order.subtotal)} />
                <Row k="Delivery" v={rs(order.deliveryFee)} />
                {order.codFee > 0 && <Row k="COD charge" v={rs(order.codFee)} />}
                <Row k="Total" v={rs(order.total)} bold />
              </dl>
            </Card>

            <Card title="Customer & delivery">
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <Row k="Name" v={order.customerName} />
                <Row k="Phone / WhatsApp" v={order.phone} />
                <Row k="Email" v={order.email ?? "—"} />
                <Row k="City" v={order.city} />
                <Row k="Postal code" v={order.postalCode ?? "—"} />
              </dl>
              <p className="mt-3 text-sm font-medium">Address</p>
              <p className="whitespace-pre-line text-sm">{order.address}</p>
              {order.notes && (
                <>
                  <p className="mt-3 text-sm font-medium">Customer&apos;s notes</p>
                  <p className="whitespace-pre-line text-sm">{order.notes}</p>
                </>
              )}
            </Card>

            <Card title="History">
              <ul className="space-y-2 text-sm">
                {events.map((e, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="text-muted-foreground">{when(e.at)}</span>
                    <span className="font-medium">{e.actor}</span>
                    <span>
                      {FIELD_LABEL[e.field] ?? e.field}
                      {e.field !== "created" && e.field !== "internalNotes" && (
                        <>
                          : {e.oldValue ?? "—"} → {e.newValue ?? "—"}
                        </>
                      )}
                      {e.field === "internalNotes" && " updated"}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="lg:col-span-2">
            <Card title="Manage">
              <p className="mb-4 text-sm">
                {PAYMENT_LABEL[order.paymentMethod]} · <strong>{PAYMENT_STATUS_LABEL[order.paymentStatus]}</strong>
              </p>
              <OrderEditor
                csrf={session.csrfToken}
                order={{
                  orderNumber: order.orderNumber,
                  status: order.status,
                  paymentStatus: order.paymentStatus,
                  paymentMethod: order.paymentMethod,
                  total: order.total,
                  courier: order.courier,
                  trackingNumber: order.trackingNumber,
                  internalNotes: order.internalNotes,
                  codRemittedAmount: order.codRemittedAmount,
                  codRemittedAt: order.codRemittedAt,
                  codRemittanceRef: order.codRemittanceRef,
                }}
              />
            </Card>
          </div>
        </div>
      </div>
    </section>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-5">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${bold ? "font-bold" : ""}`}>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right">{v}</dd>
    </div>
  );
}

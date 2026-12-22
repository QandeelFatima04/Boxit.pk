import Link from "next/link";
import { LogoutButton } from "@/components/admin/admin-client";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/admin/guard";
import { PAYMENT_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/commerce/notify";
import { listOrders } from "@/lib/commerce/orders";
import { getDb, ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/db";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;
const cap = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage();
  const sp = await searchParams;
  const status = one(sp.status);
  const paymentStatus = one(sp.payment);
  const q = one(sp.q);
  const page = Math.max(1, Number.parseInt(one(sp.page), 10) || 1);
  const { orders, total } = listOrders(getDb(), {
    status,
    paymentStatus,
    q,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number) => {
    const u = new URLSearchParams();
    if (status) u.set("status", status);
    if (paymentStatus) u.set("payment", paymentStatus);
    if (q) u.set("q", q);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `/admin?${s}` : "/admin";
  };

  return (
    <section className="section">
      <div className="container-page">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-[family-name:var(--font-heading)] text-3xl font-bold">Orders</h1>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            Signed in as {session.username}
            <LogoutButton csrf={session.csrfToken} />
          </div>
        </div>

        <form method="get" className="mt-6 flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
          <label className="grid gap-1 text-sm">
            Search
            <input
              name="q"
              defaultValue={q}
              placeholder="Order no., name, phone, city"
              className="h-10 w-64 rounded-lg border bg-background px-2.5"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Order status
            <select name="status" defaultValue={status} className="h-10 rounded-lg border bg-background px-2.5">
              <option value="">All</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {cap(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Payment
            <select name="payment" defaultValue={paymentStatus} className="h-10 rounded-lg border bg-background px-2.5">
              <option value="">All</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PAYMENT_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit">Filter</Button>
          {(status || paymentStatus || q) && (
            <Link href="/admin" className="text-sm underline">
              Clear
            </Link>
          )}
        </form>

        <p className="mt-4 text-sm text-muted-foreground">
          {total} order{total === 1 ? "" : "s"}
        </p>

        <div className="mt-2 overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">City</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {orders.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    No orders yet.
                  </td>
                </tr>
              )}
              {orders.map((o) => (
                <tr key={o.orderNumber} className="hover:bg-muted/30">
                  <td className="px-4 py-3 font-mono whitespace-nowrap">
                    <Link href={`/admin/orders/${o.orderNumber}`} className="font-semibold text-brand underline-offset-2 hover:underline">
                      {o.orderNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {new Date(o.createdAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" })}
                  </td>
                  <td className="px-4 py-3">
                    {o.customerName}
                    <span className="block text-xs text-muted-foreground">{o.phone}</span>
                  </td>
                  <td className="px-4 py-3">{o.city}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{rs(o.total)}</td>
                  <td className="px-4 py-3">
                    {PAYMENT_LABEL[o.paymentMethod]}
                    <span className="block text-xs text-muted-foreground">{PAYMENT_STATUS_LABEL[o.paymentStatus]}</span>
                  </td>
                  <td className="px-4 py-3">{cap(o.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
            {page > 1 ? <Link href={pageHref(page - 1)} className="underline">← Newer</Link> : <span />}
            <span className="text-muted-foreground">
              Page {page} of {pages}
            </span>
            {page < pages ? <Link href={pageHref(page + 1)} className="underline">Older →</Link> : <span />}
          </nav>
        )}
      </div>
    </section>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function AdminLoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: fd.get("username"), password: fd.get("password") }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        router.replace("/admin");
        router.refresh();
        return;
      }
      setError(data.error ?? "Sign-in failed.");
    } catch {
      setError("We couldn't reach the server.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="admin-user">Username</Label>
        <Input id="admin-user" name="username" autoComplete="username" required className="h-11 text-base" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="admin-pass">Password</Label>
        <Input
          id="admin-pass"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-11 text-base"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sign in
      </Button>
    </form>
  );
}

export function LogoutButton({ csrf }: { csrf: string }) {
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await fetch("/api/admin/logout", { method: "POST", headers: { "x-csrf-token": csrf } }).catch(() => null);
        router.replace("/admin/login");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}

type Editable = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  total: number;
  courier: string | null;
  trackingNumber: string | null;
  internalNotes: string | null;
  codRemittedAmount: number | null;
  codRemittedAt: string | null;
  codRemittanceRef: string | null;
};

const ORDER_STATUS_OPTIONS = [
  ["pending", "Pending"],
  ["confirmed", "Confirmed"],
  ["processing", "Processing"],
  ["dispatched", "Dispatched"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
] as const;

const PAYMENT_STATUS_OPTIONS = [
  ["unpaid", "Unpaid"],
  ["pending_collection", "Pending collection (COD)"],
  ["paid", "Paid"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
] as const;

const selectCls =
  "h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** Edit an order's status, payment, courier details, notes and COD remittance. */
export function OrderEditor({ order, csrf }: { order: Editable; csrf: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? "");
    const amount = text("codRemittedAmount").replace(/[,\s]/g, "");
    if (amount && !/^\d+$/.test(amount)) {
      setError("Remitted amount must be a whole number of rupees.");
      return;
    }
    const patch: Record<string, unknown> = {
      status: text("status"),
      paymentStatus: text("paymentStatus"),
      courier: text("courier"),
      trackingNumber: text("trackingNumber"),
      internalNotes: text("internalNotes"),
    };
    if (order.paymentMethod === "cod") {
      patch.codRemittedAmount = amount ? Number(amount) : null;
      patch.codRemittedAt = text("codRemittedAt") || null;
      patch.codRemittanceRef = text("codRemittanceRef");
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${order.orderNumber}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Could not save.");
      toast.success("Order updated");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ed-status">Order status</Label>
          <select id="ed-status" name="status" defaultValue={order.status} className={selectCls}>
            {ORDER_STATUS_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ed-payment">Payment status</Label>
          <select id="ed-payment" name="paymentStatus" defaultValue={order.paymentStatus} className={selectCls}>
            {PAYMENT_STATUS_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ed-courier">Courier</Label>
          <Input id="ed-courier" name="courier" defaultValue={order.courier ?? ""} maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ed-tracking">Tracking number</Label>
          <Input id="ed-tracking" name="trackingNumber" defaultValue={order.trackingNumber ?? ""} maxLength={120} />
        </div>
      </div>

      {order.paymentMethod === "cod" && (
        <fieldset className="rounded-xl border p-4">
          <legend className="px-1 text-sm font-semibold">Courier remittance (COD)</legend>
          <p className="mb-3 text-xs text-muted-foreground">
            Record the cash the courier has passed on to you. This is kept separate from the order status.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ed-remit-amount">Amount received (Rs)</Label>
              <Input
                id="ed-remit-amount"
                name="codRemittedAmount"
                inputMode="numeric"
                defaultValue={order.codRemittedAmount ?? ""}
                placeholder={String(order.total)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ed-remit-date">Date received</Label>
              <Input id="ed-remit-date" name="codRemittedAt" type="date" defaultValue={order.codRemittedAt ?? ""} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ed-remit-ref">Reference</Label>
              <Input id="ed-remit-ref" name="codRemittanceRef" defaultValue={order.codRemittanceRef ?? ""} maxLength={120} />
            </div>
          </div>
        </fieldset>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="ed-notes">Internal notes (never shown to the customer)</Label>
        <Textarea id="ed-notes" name="internalNotes" rows={4} defaultValue={order.internalNotes ?? ""} maxLength={2000} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
      </Button>
    </form>
  );
}

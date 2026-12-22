import { NextResponse } from "next/server";
import { requireAdminMutation } from "@/lib/admin/guard";
import { updateOrder, validatePatch } from "@/lib/commerce/orders";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Staff update an order: status, payment status, courier, tracking, notes, COD remittance. */
export async function PATCH(request: Request, { params }: { params: Promise<{ number: string }> }) {
  const auth = requireAdminMutation(request);
  if (auth instanceof NextResponse) return auth;
  const { number } = await params;

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 10_000) throw new Error("too large");
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "We couldn't read that change." }, { status: 400 });
  }

  const patch = validatePatch(body);
  if (!patch.ok) return NextResponse.json({ ok: false, error: patch.error }, { status: 400 });

  const order = updateOrder(getDb(), number, patch.value, auth.session.username);
  if (!order) return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
  return NextResponse.json({ ok: true, order }, { headers: { "Cache-Control": "no-store" } });
}

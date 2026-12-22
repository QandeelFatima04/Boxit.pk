import { sendMailLocal } from "@/lib/mailer";
import { allowConfirmation } from "@/lib/lead-guard";
import { site } from "@/lib/site";
import type { Order } from "./orders";

const MAIL_FROM = process.env.MAIL_FROM_ADDR || "info@boxit.pk";
const ORDERS_TO = process.env.ORDERS_NOTIFY_EMAIL || process.env.LEADS_NOTIFY_EMAIL || "info@boxit.pk";

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

export const PAYMENT_LABEL: Record<Order["paymentMethod"], string> = {
  cod: "Cash on Delivery",
  online: "Online payment",
};

export const PAYMENT_STATUS_LABEL: Record<Order["paymentStatus"], string> = {
  unpaid: "Not paid",
  pending_collection: "To be paid on delivery",
  paid: "Paid",
  failed: "Payment failed",
  refunded: "Refunded",
};

function itemLines(order: Order) {
  return order.items
    .map(
      (i) =>
        `- ${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ""}: ${i.qty.toLocaleString("en-PK")} ${i.unitNoun} × ${rs(i.unitPrice)} = ${rs(i.lineTotal)}`,
    )
    .join("\n");
}

function totals(order: Order) {
  return (
    `Subtotal: ${rs(order.subtotal)}\n` +
    `Delivery: ${order.deliveryFee ? rs(order.deliveryFee) : "Free"}\n` +
    (order.codFee ? `Cash on Delivery charge: ${rs(order.codFee)}\n` : "") +
    `Total: ${rs(order.total)}`
  );
}

/** Tell the team about a new order. Returns false if the email could not be sent. */
export async function notifyTeamOfOrder(order: Order): Promise<boolean> {
  const text =
    `New order ${order.orderNumber}\n\n` +
    `${itemLines(order)}\n\n${totals(order)}\n\n` +
    `Payment: ${PAYMENT_LABEL[order.paymentMethod]} (${PAYMENT_STATUS_LABEL[order.paymentStatus]})\n\n` +
    `Customer: ${order.customerName}\nPhone: ${order.phone}\n` +
    (order.email ? `Email: ${order.email}\n` : "") +
    `City: ${order.city}\nAddress: ${order.address}\n` +
    (order.postalCode ? `Postal code: ${order.postalCode}\n` : "") +
    (order.notes ? `Notes: ${order.notes}\n` : "") +
    `\nManage it: ${site.url}/admin/orders/${order.orderNumber}`;
  try {
    await sendMailLocal({
      fromName: "Boxit Orders",
      fromAddr: MAIL_FROM,
      to: ORDERS_TO,
      replyTo: order.email ?? undefined,
      subject: `New order ${order.orderNumber} — ${rs(order.total)} (${PAYMENT_LABEL[order.paymentMethod]})`,
      text,
    });
    return true;
  } catch (err) {
    console.error("[order] team notification failed", order.orderNumber, err);
    return false;
  }
}

/**
 * Confirm the order to the customer, if they gave an email. The text holds no
 * free text they typed (address, notes), so a fake order placed in someone
 * else's name can't be used to send that person arbitrary words from us.
 */
export async function confirmOrderToCustomer(order: Order, orderUrl: string): Promise<void> {
  if (!order.email || !allowConfirmation(order.email)) return;
  const text =
    `Hi,\n\nThank you for your order with Boxit. Here are the details.\n\n` +
    `Order number: ${order.orderNumber}\n\n${itemLines(order)}\n\n${totals(order)}\n\n` +
    `Payment: ${PAYMENT_LABEL[order.paymentMethod]}` +
    (order.paymentMethod === "cod" ? ` — please keep ${rs(order.total)} ready for the courier.` : "") +
    `\nDelivering to: ${order.city}\n\n` +
    `View your order any time:\n${orderUrl}\n\n` +
    `We'll confirm your order shortly. Questions? Reply to this email, call ${site.phoneDisplay} or WhatsApp us.\n\n` +
    `— Boxit\n${site.url}`;
  try {
    await sendMailLocal({
      fromName: "Boxit",
      fromAddr: MAIL_FROM,
      to: order.email,
      replyTo: ORDERS_TO,
      subject: `Your Boxit order ${order.orderNumber}`,
      text,
    });
  } catch (err) {
    console.error("[order] customer confirmation failed", order.orderNumber, err);
  }
}

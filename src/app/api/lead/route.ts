import { NextResponse } from "next/server";
import { sendMailLocal } from "@/lib/mailer";
import { saveLead } from "@/lib/lead-store";
import {
  allowConfirmation,
  allowSubmission,
  clientIp,
  clip,
  sameOrigin,
} from "@/lib/lead-guard";
import { site } from "@/lib/site";

// Node runtime required: the mailer opens a TCP socket to the local SMTP relay.
export const runtime = "nodejs";

// Lead intake: contact form, RFQ, and packaging-fit quiz all post here.
// Saves every lead to disk, emails the team inbox, and sends the lead a fixed
// confirmation via the co-located Mailcow relay. Attribution (UTMs) is included
// so every lead is attributable to a channel.

export type LeadPayload = {
  type: "contact" | "quote" | "quiz" | "sample_kit" | "newsletter" | "lead_magnet";
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  businessType?: string;
  message?: string;
  product?: string;
  quantity?: string;
  timeline?: string;
  answers?: Record<string, string>;
  attribution?: Record<string, string>;
};

const TYPES: LeadPayload["type"][] = [
  "contact",
  "quote",
  "quiz",
  "sample_kit",
  "newsletter",
  "lead_magnet",
];

// Downloads the confirmation email may link to, keyed by the magnet's slug.
// The link is chosen here, never taken from the request, so nobody can make
// info@boxit.pk mail out a link of their choosing.
const MAGNET_FILES: Record<string, string> = {
  "csr-gifting-guide": "/downloads/boxit-plantable-csr-gifting-guide.pdf",
};

const MAX_BODY_BYTES = 20_000;

function isEmail(v: string) {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(v);
}

const MAIL_FROM = process.env.MAIL_FROM_ADDR || "info@boxit.pk";
const NOTIFY_TO = process.env.LEADS_NOTIFY_EMAIL || "info@boxit.pk";

const LABELS: Record<LeadPayload["type"], string> = {
  contact: "message",
  quote: "quote request",
  quiz: "packaging quiz",
  sample_kit: "sample kit request",
  newsletter: "newsletter signup",
  lead_magnet: "guide download",
};

function clipRecord(v: unknown, maxKeys = 30): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v).slice(0, maxKeys)) {
    const c = clip(val, 1000);
    if (c) out[k.slice(0, 60)] = c;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Keep only known fields, as trimmed strings of bounded length. */
function clean(raw: Record<string, unknown>): LeadPayload {
  return {
    type: raw.type as LeadPayload["type"],
    name: clip(raw.name, 120),
    email: clip(raw.email, 200),
    phone: clip(raw.phone, 40),
    company: clip(raw.company, 200),
    businessType: clip(raw.businessType, 120),
    message: clip(raw.message, 5000),
    product: clip(raw.product, 1000),
    quantity: clip(raw.quantity, 120),
    timeline: clip(raw.timeline, 120),
    answers: clipRecord(raw.answers),
    attribution: clipRecord(raw.attribution),
  };
}

// Internal notification to the team inbox — Reply-To the lead so a reply reaches them.
async function notifyTeam(payload: LeadPayload): Promise<boolean> {
  const lines = Object.entries(payload)
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
    .join("\n");
  try {
    await sendMailLocal({
      fromName: "Boxit Website",
      fromAddr: MAIL_FROM,
      to: NOTIFY_TO,
      replyTo: payload.email && isEmail(payload.email) ? payload.email : undefined,
      subject: `New ${payload.type} lead${payload.company ? ` — ${payload.company}` : ""}`,
      text: lines,
    });
    return true;
  } catch (err) {
    console.error("[lead] notify email failed", err);
    return false;
  }
}

// Confirmation to the lead. Its text is fixed: nothing the visitor typed is
// echoed back, so the endpoint can't be used to mail arbitrary text to others.
async function confirmToLead(payload: LeadPayload) {
  if (!payload.email || !isEmail(payload.email)) return;
  if (!allowConfirmation(payload.email)) {
    console.warn("[lead] confirmation skipped: rate limit");
    return;
  }

  const label = LABELS[payload.type];
  const isNewsletter = payload.type === "newsletter";
  const isLeadMagnet = payload.type === "lead_magnet";
  const magnetFile = isLeadMagnet ? MAGNET_FILES[payload.answers?.magnet ?? ""] : undefined;

  const opening = isLeadMagnet
    ? `Here's your guide — download it any time from the link below. We'll also ` +
      `send occasional plantable-packaging ideas; unsubscribe any time.`
    : isNewsletter
    ? `You're on the list. We'll send occasional ideas on plantable packaging, ` +
      `seed paper and CSR gifting in Pakistan — no spam, unsubscribe any time.`
    : `Thanks for reaching out to Boxit — we've received your ${label} and our team will get back to you shortly.`;

  const body =
    `Hi,\n\n` +
    `${opening}\n\n` +
    (magnetFile ? `Download your guide:\n${site.url}${magnetFile}\n\n` : "") +
    (isNewsletter || isLeadMagnet
      ? `Want to move faster? Reply to this email or message us on WhatsApp any time.\n\n`
      : `If it's urgent, reply to this email or message us on WhatsApp.\n\n`) +
    `— Boxit\n${site.url}`;

  try {
    await sendMailLocal({
      fromName: "Boxit",
      fromAddr: MAIL_FROM,
      to: payload.email,
      replyTo: NOTIFY_TO,
      subject: isLeadMagnet
        ? "Your plantable CSR gifting guide — Boxit"
        : isNewsletter
        ? "You're subscribed — Boxit"
        : "We've received your request — Boxit",
      text: body,
    });
  } catch (err) {
    console.error("[lead] confirmation email failed", err);
  }
}

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(request: Request) {
  if (!sameOrigin(request, site.url)) {
    return fail("Please send this from the form on boxit.pk, or message us on WhatsApp.", 403);
  }
  if (!allowSubmission(clientIp(request))) {
    return fail(
      "We've had several requests from you in the last few minutes. Please wait a little, or message us on WhatsApp.",
      429,
    );
  }

  let raw: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return fail("That's more than we can take in one go. Please shorten it, or send it on WhatsApp.", 413);
    }
    raw = JSON.parse(text);
    if (!raw || typeof raw !== "object") throw new Error("not an object");
  } catch {
    return fail("We couldn't read that request. Please try again, or send us the details on WhatsApp.", 400);
  }

  const payload = clean(raw);
  if (!TYPES.includes(payload.type)) {
    return fail("Something went wrong at our end. Please try again, or message us on WhatsApp.", 400);
  }
  if (payload.email && !isEmail(payload.email)) {
    return fail("That email address doesn't look right. Please check it and resend.", 400);
  }
  // Need at least one way to reach the lead.
  if (!payload.email && !payload.phone) {
    return fail("Please add an email or phone number so we can send your quote.", 400);
  }

  console.log("[lead] received", payload.type); // no personal details in the logs
  const [saved, notified] = await Promise.all([saveLead(payload), notifyTeam(payload)]);

  // If the lead is neither on disk nor in the inbox, it is lost: say so, so the
  // visitor can send it on WhatsApp instead of waiting for a reply that won't come.
  if (!saved && !notified) {
    return fail(
      "We couldn't record your request just now. Please message us on WhatsApp so it doesn't get lost.",
      503,
    );
  }

  await confirmToLead(payload);
  return NextResponse.json({ ok: true });
}

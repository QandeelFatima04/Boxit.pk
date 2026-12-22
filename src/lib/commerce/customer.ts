// Checkout field rules, shared by the checkout form (for instant messages) and
// the order API (which is the one that counts).

export type CustomerInput = {
  name: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  postalCode: string;
  notes: string;
};

export type Customer = {
  name: string;
  /** Normalised to +92XXXXXXXXXX. */
  phone: string;
  email: string | null;
  city: string;
  address: string;
  postalCode: string | null;
  notes: string | null;
};

export type FieldErrors = Partial<Record<keyof CustomerInput, string>>;

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
// Keep line breaks in the address and notes, but nothing else unusual.
const multiline = (v: unknown) =>
  typeof v === "string"
    ? v.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
    : "";
// Control characters have no place in a name or an address.
const hasControl = (s: string) => /[\u0000-\u0008\u000b-\u001f\u007f]/.test(s);

/** Pakistani mobile number → +923XXXXXXXXX, or null. */
export function normalisePkMobile(raw: string): string | null {
  const digits = raw.replace(/[\s\-().]/g, "");
  const m = /^(?:\+92|0092|92|0)(3\d{9})$/.exec(digits);
  return m ? `+92${m[1]}` : null;
}

export function validateCustomer(raw: unknown): { ok: true; value: Customer } | { ok: false; errors: FieldErrors } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};

  const name = text(r.name);
  if (name.length < 2 || name.length > 100 || hasControl(name)) errors.name = "Please enter your full name.";

  const phone = normalisePkMobile(text(r.phone));
  if (!phone) errors.phone = "Please enter a Pakistani mobile number, e.g. 0300 1234567.";

  const emailRaw = text(r.email);
  const email = emailRaw || null;
  if (email && (email.length > 200 || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email))) {
    errors.email = "That email address doesn't look right.";
  }

  const city = text(r.city);
  if (city.length < 2 || city.length > 60 || hasControl(city)) errors.city = "Please choose your city.";

  const address = multiline(r.address);
  if (address.length < 10 || address.length > 500 || hasControl(address)) {
    errors.address = "Please enter your complete delivery address (house, street, area).";
  }

  const postalRaw = text(r.postalCode);
  const postalCode = postalRaw || null;
  if (postalCode && !/^\d{5}$/.test(postalCode)) errors.postalCode = "Postal codes in Pakistan have 5 digits.";

  const notesRaw = multiline(r.notes);
  const notes = notesRaw || null;
  if (notes && (notes.length > 500 || hasControl(notes))) errors.notes = "Please keep notes under 500 characters.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, phone: phone!, email, city, address, postalCode, notes } };
}

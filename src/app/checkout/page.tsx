import type { Metadata } from "next";
import { CheckoutForm } from "@/components/commerce/checkout-form";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <section className="section">
      <div className="container-page">
        <h1 className="mb-8 font-[family-name:var(--font-heading)] text-3xl font-bold">Checkout</h1>
        <CheckoutForm />
      </div>
    </section>
  );
}

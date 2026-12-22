import { NextResponse } from "next/server";
import { codEnabled, commerceEnabled, loadCommerceConfig } from "@/lib/commerce/config";
import { buildOffers } from "@/lib/commerce/pricing";
import { getAllProducts } from "@/lib/content";

// What can be bought online right now, at what price, and where it can be
// delivered. Product pages stay static and ask this at runtime, so turning
// ordering on or changing a price needs no rebuild. When ordering is off this
// says so and the pages keep their Request a Quote buttons.

export const dynamic = "force-dynamic";

export type CatalogResponse =
  | { enabled: false }
  | {
      enabled: true;
      offers: ReturnType<typeof buildOffers>;
      delivery: {
        cities: { name: string; fee: number }[];
        flatRate: number | null;
        freeDeliveryOver: number | null;
        estimate: string | null;
      };
      cod: { available: boolean; fee: number; maxOrderValue: number | null };
    };

export function GET() {
  const config = loadCommerceConfig();
  const headers = { "Cache-Control": "no-store" };
  if (!commerceEnabled(config)) {
    return NextResponse.json<CatalogResponse>({ enabled: false }, { headers });
  }
  const offers = buildOffers(getAllProducts(), config);
  if (!Object.keys(offers).length) return NextResponse.json<CatalogResponse>({ enabled: false }, { headers });
  return NextResponse.json<CatalogResponse>(
    {
      enabled: true,
      offers,
      delivery: config.delivery,
      cod: { available: codEnabled(config), fee: config.cod.fee, maxOrderValue: config.cod.maxOrderValue },
    },
    { headers },
  );
}

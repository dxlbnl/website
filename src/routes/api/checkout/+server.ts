import Stripe from "stripe";
import {
  STRIPE_SECRET_KEY,
  SHIPPING_PRICE_NL,
  SHIPPING_PRICE_EU,
  SHIPPING_PRICE_WORLD
} from "$app/env/private";
import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { REGIONS, countriesIn, getRegion, isEU, type Region } from "#lib/utils/location.ts";
import { z } from "zod";
import { loadProduct } from "#lib/server/products.ts";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";

export const prerender = false;
export const trailingSlash = "ignore";

const SHIPPING_RATES_MAP: Record<NonNullable<Region>, { amount: number; label: string }> = {
  NL: {
    label: "Shipping NL",
    amount: parseInt(SHIPPING_PRICE_NL),
  },
  EU: {
    label: "Shipping EU",
    amount: parseInt(SHIPPING_PRICE_EU),
  },
  World: {
    label: "Shipping World",
    amount: parseInt(SHIPPING_PRICE_WORLD),
  },
};

const bodySchema = z.object({
  product: z.string(),
  region: z.enum(REGIONS).optional(),
});

export const POST: RequestHandler = async ({ request, url }) => {
  const { blocked } = await rateLimit("checkout", request);
  if (blocked) return rateLimitedResponse();

  const stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2026-08-26.dahlia" });
  const parseResult = bodySchema.safeParse(await request.json());

  if (!parseResult.success) {
    error(400, "Missing product");
  }
  const product = await loadProduct(parseResult.data.product);

  if (!product?.stripeProduct) {
    error(400, "Not a valid product");
  }
  if (product.status === "sold-out") {
    error(409, "This product is sold out");
  }
  const isPreorder = product.status === "coming-soon";

  // Where the buyer says it goes, or else where they are.
  const country = request.headers.get("x-vercel-ip-country");
  const region = parseResult.data.region ?? (country ? getRegion(country) : null);
  if (!region) {
    error(400, "Missing region");
  }
  const eu = isEU(region);

  const shipping = SHIPPING_RATES_MAP[region];

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    automatic_tax: { enabled: true }, // Turns on tax calculation
    tax_id_collection: { enabled: true }, // For EU B2B sales
    shipping_address_collection: {
      // Price, VAT and shipping are set for this region, so the address has to be in it.
      allowed_countries: countriesIn(region),
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          product: product.stripeProduct,
          unit_amount: eu ? product.priceIncl : product.priceExcl,
          tax_behavior: eu ? "inclusive" : "exclusive",
        },
      },
    ],
    success_url: `${url.origin}/order/success/?product=${product.id}${isPreorder ? "&preorder" : ""}`,
    cancel_url: `${url.origin}/catalogue/${product.id}/`,
    shipping_options: [
      {
        shipping_rate_data: {
          type: "fixed_amount",
          fixed_amount: {
            amount: shipping.amount, // Example amounts in cents
            currency: "eur",
          },
          display_name: shipping.label,
          tax_code: "txcd_92010001",
          tax_behavior: eu ? "inclusive" : "exclusive",
        },
      },
    ],
    metadata: {
      productId: product.id,
      isPreorder: String(isPreorder),
    },
  });

  return Response.json({ url: session.url });
};

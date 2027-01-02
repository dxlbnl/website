# Catalogue

> Sources: Internal, 2026-05-03
> Updated: 2026-05-03

## What it is

The product storefront. Lists hardware for sale with specs, pricing, and a buy button that goes straight to Stripe Checkout. No cart — each product is bought individually.

Route: `/catalogue/` (list), `/catalogue/[id]/` (product detail with checkout).

## Core user stories

**Browse available products**
A visitor lands on `/catalogue/` and sees all products sorted by status: available first, then coming-soon, then sold-out.

**Buy a module**
I open the product page for the Distrans AR-1. I see the price, specs, and a buy button. I click it. I land on a Stripe Checkout page with shipping calculated for my region and tax handled automatically. After payment I get a confirmation email.

**Pre-order**
The product status is `coming-soon`. The buy button still works — it's a pre-order. I pay now, the order is logged, and I get a receipt noting it's a pre-order.

## Product content

The text of a product is a Markdown file in `/content/products/*.md`. The file slug is the product ID. Key frontmatter fields:

| Field | Notes |
|-------|-------|
| `id` | URL slug and internal identifier |
| `name` | Display name |
| `specs` | Key-value pairs, rendered as a spec table |
| `tindieUrl` | Optional alternative purchase link |
| `images` | Gallery image paths |

## Prices and stock

These are in the table `shop_products`, and change at `/admin/products/`:

| Column | Notes |
|-------|-------|
| `status` | `available`, `sold-out`, `coming-soon` |
| `price_incl` | EUR cents, VAT-inclusive (shown to EU buyers) |
| `price_excl` | EUR cents, VAT-exclusive (shown to non-EU buyers) |
| `stripe_product` | Stripe product ID, required for checkout to work |
| `stock` | How many are left. Empty is not counted |

- A product without a row is not on the site yet. Save its price at `/admin/products/` to show it.
- At a stock of zero or less the product is sold out, whatever its status says. This also holds for a pre-order.
- An order lowers the stock by one, and a payment that fails later gives it back. Setting an order to cancelled does not, so correct the stock by hand.
- Two people can pay for the last one at the same time. The stock is then below zero.
- The homepage, the catalogue and the product pages show a change after about a minute. Checkout uses it right away. The button under a note is made at the build, so it changes with the next deploy.

## Checkout flow

1. Visitor clicks Buy on `/catalogue/[id]/`.
2. Browser POSTs to `/api/checkout` with the product ID and region. It refuses a product that is sold out.
3. The buyer picks a region on the product page (NL / EU / outside the EU). Without a choice, the server uses the `x-vercel-ip-country` header.
4. A Stripe Checkout session is created with:
   - The price, VAT and shipping rate for that region. Stripe only accepts an address in it.
   - Automatic tax calculation enabled.
   - Tax ID collection enabled (EU B2B reverse charge).
   - `isPreorder` flag in metadata if status is `coming-soon`.
5. Visitor is redirected to Stripe Checkout.
6. On success, Stripe fires a webhook to `/api/stripe-webhook`, which:
   - Writes the order to the `orders` database table and lowers the stock.
   - Sends an order confirmation email to the customer via Resend, with a link to `/order/status/`. The link opens that one order for a year. It is signed with `STRIPE_WEBHOOK_SECRET`, so a new secret ends the links sent before.
   - Sends a plain-text notification to the admin email.

## Shipping rates

Rates are amounts in euro cents, in environment variables:

| Region | Env var |
|--------|---------|
| Netherlands | `SHIPPING_PRICE_NL` |
| EU (excluding NL) | `SHIPPING_PRICE_EU` |
| Rest of world | `SHIPPING_PRICE_WORLD` |

## See Also

- [Stripe Configuration](../expertise/stripe.md)
- [Content Architecture](../concepts/content-architecture.md)

CREATE TYPE "public"."product_status" AS ENUM('available', 'coming-soon', 'sold-out');--> statement-breakpoint
CREATE TABLE "shop_products" (
	"product_id" text PRIMARY KEY NOT NULL,
	"status" "product_status" NOT NULL,
	"price_incl" integer NOT NULL,
	"price_excl" integer NOT NULL,
	"stripe_product" text,
	"stock" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- What the product files said when these fields moved here.
INSERT INTO "shop_products" ("product_id", "status", "price_incl", "price_excl", "stripe_product") VALUES
	('conduit-pdx2', 'coming-soon', 20000, 18000, 'prod_URehddAUUGWEn3'),
	('distrans-ar1', 'coming-soon', 25000, 22000, 'prod_UPliTmeI7Z57hB');

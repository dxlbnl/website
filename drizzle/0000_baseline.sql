-- The live database already had these tables when migrations began, so every statement here may find its work done.
DO $$ BEGIN
	CREATE TYPE "public"."fulfillment_status" AS ENUM('unfulfilled', 'shipped', 'delivered', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_opens" (
	"id" serial PRIMARY KEY NOT NULL,
	"resend_email_id" text NOT NULL,
	"broadcast_id" text,
	"recipient_email" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_opens_resend_email_id_unique" UNIQUE("resend_email_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mailing_broadcasts" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"broadcast_id" text NOT NULL,
	"recipient_count" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mailing_broadcasts_broadcast_id_unique" UNIQUE("broadcast_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"stripe_session_id" text NOT NULL,
	"product_id" text NOT NULL,
	"price_id" text NOT NULL,
	"customer_email" text,
	"amount_total" integer,
	"currency" text,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"shipping_name" text,
	"shipping_address" json,
	"is_preorder" boolean DEFAULT false NOT NULL,
	"fulfillment_status" "fulfillment_status" DEFAULT 'unfulfilled' NOT NULL,
	"resend_email_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_stripe_session_id_unique" UNIQUE("stripe_session_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"path" text NOT NULL,
	"referrer" text,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"session_id" text,
	"visitor_hash" text,
	"country" text,
	"city" text,
	"device_type" text,
	"os" text,
	"browser" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "share_sessions" (
	"id" varchar(8) PRIMARY KEY NOT NULL,
	"offer" text NOT NULL,
	"host_name" text DEFAULT '' NOT NULL,
	"host_device_id" varchar(36),
	"target_device_id" varchar(36),
	"answer" text,
	"peer_name" text,
	"guest_device_id" varchar(36),
	"approved" boolean DEFAULT false NOT NULL,
	"denied" boolean DEFAULT false NOT NULL,
	"ip" varchar(45),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

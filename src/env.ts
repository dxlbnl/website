import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	RESEND_API_KEY: { static: true },
	RESEND_SEGMENT_ID: { static: true },
	STRIPE_SECRET_KEY: { static: true },
	STRIPE_WEBHOOK_SECRET: { static: true },
	RESEND_FROM: { static: true },
	RESEND_REPLY_TO: { static: true },
	RESEND_ADMIN_EMAIL: { static: true },
	RESEND_WEBHOOK_SECRET: { static: true },
	SHIPPING_PRICE_NL: { static: true },
	SHIPPING_PRICE_EU: { static: true },
	SHIPPING_PRICE_WORLD: { static: true },
	AUTH_SECRET: { static: true },
	OWNERS: { static: true },
	PUBLIC_COUNTRIES_EU: { public: true, static: true },
	PUBLIC_COUNTRIES_WORLD: { public: true, static: true },
	PUBLIC_SITE_URL: { public: true, static: true },
	DATABASE_URL: { static: true }
});

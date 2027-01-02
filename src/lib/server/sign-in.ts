import { createOwnerSignIn, readOwners } from '@dxlbnl/canvas-auth';
import { waitUntil } from '@vercel/functions';
import { Resend } from 'resend';
import { dev } from '$app/env';
import { AUTH_SECRET, OWNERS, RESEND_API_KEY, RESEND_FROM } from '$app/env/private';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';

/** Online never the address of the request: a visitor can make that up, and the link would go there. */
function getSiteUrl(requestUrl: URL): string {
	if (dev) return requestUrl.origin;
	const { VERCEL_ENV, VERCEL_BRANCH_URL } = process.env;
	return VERCEL_ENV === 'preview' && VERCEL_BRANCH_URL
		? `https://${VERCEL_BRANCH_URL}`
		: PUBLIC_SITE_URL;
}

async function sendLink(mail: { email: string; link: string; minutes: number; key: string }) {
	const { error } = await new Resend(RESEND_API_KEY).emails.send(
		{
			from: RESEND_FROM,
			to: mail.email,
			subject: 'Sign in to dexterlabs.nl',
			text: `Open this link to sign in:\n\n${mail.link}\n\nIt works once, for ${mail.minutes} minutes. Did you not ask for it? Then you can ignore this email.`
		},
		{ idempotencyKey: mail.key }
	);
	if (error) throw new Error(`Resend refused the sign-in email: ${error.message}`);
}

export const signIn = createOwnerSignIn({
	name: 'Dexterlabs',
	cookiePrefix: 'dxlb',
	secret: AUTH_SECRET,
	owners: readOwners(OWNERS),
	paths: {
		signIn: '/login',
		confirm: '/login/confirm',
		home: '/admin/orders',
		protect: ['/admin']
	},
	getDatabase: async () => db,
	getRequestEvent,
	getSiteUrl,
	sendLink,
	runLater: waitUntil,
	report: (error, place) => console.error(`[sign-in] ${place}`, error)
});

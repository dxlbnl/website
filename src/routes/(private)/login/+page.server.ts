import { emailAddress } from '@dxlbnl/canvas-auth';
import { fail, redirect } from '@sveltejs/kit';
import { signIn } from '#lib/server/sign-in.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	askLink: async (event) => {
		const email = emailAddress.safeParse((await event.request.formData()).get('email'));
		if (!email.success) return fail(400, { answer: 'no-address' as const });

		const next = event.url.searchParams.get('next');
		const answer = await signIn.requestLink(event, { email: email.data, next });
		return answer === 'too-many' ? fail(429, { answer }) : { answer };
	},

	signOut: async (event) => {
		await signIn.signOut(event);
		redirect(303, '/login/');
	}
};

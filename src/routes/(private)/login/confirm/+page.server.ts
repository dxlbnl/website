import { signIn } from '#lib/server/sign-in.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => signIn.openLink(event);

export const actions: Actions = {
	default: async (event) => {
		const token = (await event.request.formData()).get('token');
		return { status: await signIn.confirmLink(event, String(token ?? '')) };
	}
};

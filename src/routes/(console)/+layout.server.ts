import type { Region } from '#lib/utils/location.ts';
import type { LayoutServerLoad } from './$types';

// Every visitor gets the same copy of a public page, so the region cannot follow the visitor here.
// The buyer picks one on the product page.
const region: Region = 'NL';

export const load: LayoutServerLoad = () => ({ region: region as Region });

export type ProductStatus = 'available' | 'sold-out' | 'coming-soon';

/** The text of a product. Price, status and stock are in the table `shopProducts`. */
export type ProductFrontmatter = {
	pageType: 'product';
	id: string;
	name: string;
	description: string;
	category: string;
	tags: string[];
	tindieUrl?: string;
	image?: string;
	images?: string[];
	specs?: Record<string, string>;
};

/** A product as the site shows and sells it. */
export type Product = ProductFrontmatter & {
	status: ProductStatus;
	stripeProduct: string | null;
	/** Euro cents */
	priceIncl: number;
	/** Euro cents */
	priceExcl: number;
};

export type NoteFrontmatter = {
	pageType: 'note';
	title: string;
	date: string;
	tags: string[];
	kind?: string;
	lede?: string;
	images?: string[];
	productId?: string;
};

export type MailingFrontmatter = {
	pageType: 'mailing';
	slug: string;
	title: string;
	subject: string;
	date: string;
	unsubscribeMessage?: string;
};

export type LegalFrontmatter = {
	pageType: 'legal';
	title: string;
	lastUpdated: string;
};

export type ProjectFrontmatter = {
	pageType: 'project';
	slug: string;
	title: string;
	description: string;
	tags: string[];
	image?: string;
	imageLight?: string;
	images?: string[];
	url?: string;
	github?: string;
	date?: string;
	archived?: boolean;
	stack?: Record<string, string>;
};

export type CVFrontmatter = {
	skills: Record<string, string[]>;
};

export type InvoiceFrontmatter = {
	pageType: 'invoice';
	factuurnr: string;
	datum: string;
	vervaldatum: string;

	verzender: {
		naam: string;
		gegevens: string[];
		kvk: string;
		btw: string;
		iban: string;
	};

	klant: {
		naam: string;
		adres: string[];
		btw_id?: string;
	};

	regels: Array<{
		omschrijving: string;
		toelichting: string;
		aantal: number;
		tarief: number;
		btw_tarief?: number;
	}>;

	btw_verlegd: boolean;
	valuta?: string;
	taal?: string;
};

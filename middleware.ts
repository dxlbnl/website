import { neon } from '@neondatabase/serverless'
import { parseDeviceType, parseOs, parseBrowser } from './src/lib/server/analytics.js'

export const config = {
	matcher: [
		'/((?!api/|_app/|_vercel/|.*\\.(?:js|css|svg|png|webp|ico|woff2?|ttf|eot|otf|map|json|txt|xml)).*)$'
	]
}

export function shouldTrack(pathname: string): boolean {
	if (
		pathname.startsWith('/api/') ||
		pathname.startsWith('/_app/') ||
		pathname.startsWith('/_vercel/') ||
		pathname.startsWith('/.well-known/')
	) {
		return false
	}
	if (/\.(js|css|svg|png|webp|ico|woff2?|ttf|eot|otf|map|json|txt|xml)$/i.test(pathname)) {
		return false
	}
	return true
}

export function normaliseReferrer(raw: string | null): string | null {
	if (raw === null) return null
	try {
		const u = new URL(raw)
		return u.origin + u.pathname
	} catch {
		return null
	}
}

export function checkSaltGuard(salt: string): void {
	if (salt === 'dxlb-default-salt') {
		console.error(
			'VISITOR_HASH_SALT is set to the insecure default value. Visitor hashes are predictable. Set a real secret in your environment.'
		)
	}
}

export function getSid(cookieHeader: string | null): { sid: string; isNew: boolean } {
	if (cookieHeader !== null) {
		for (const part of cookieHeader.split(';')) {
			const [name, ...rest] = part.trim().split('=')
			if (name.trim() === 'sid') {
				const value = rest.join('=').trim()
				if (value) {
					return { sid: value, isNew: false }
				}
			}
		}
	}
	return { sid: crypto.randomUUID(), isNew: true }
}

export default async function middleware(request: Request): Promise<Response> {
	const url = new URL(request.url)
	const pathname = url.pathname

	if (!shouldTrack(pathname)) {
		return fetch(request)
	}

	const cookieHeader = request.headers.get('cookie')
	const { sid, isNew } = getSid(cookieHeader)

	const salt = process.env.VISITOR_HASH_SALT ?? 'dxlb-default-salt'
	checkSaltGuard(salt)

	const ip =
		(request as unknown as { ip?: string }).ip ||
		(request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() ||
		''

	const ua = request.headers.get('user-agent')
	const today = new Date().toISOString().slice(0, 10)

	const data = new TextEncoder().encode(ip + (ua ?? '') + today + salt)
	const hashBuffer = await crypto.subtle.digest('SHA-256', data)
	const hashArray = Array.from(new Uint8Array(hashBuffer))
	const visitorHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')

	const country = request.headers.get('x-vercel-ip-country')
	const city = request.headers.get('x-vercel-ip-city')
	const referrer = normaliseReferrer(request.headers.get('referer'))
	const deviceType = parseDeviceType(ua)
	const os = parseOs(ua)
	const browser = parseBrowser(ua)

	if (process.env.DATABASE_URL) {
		const sql = neon(process.env.DATABASE_URL)
		sql`
			INSERT INTO pageviews (path, referrer, session_id, visitor_hash, country, city, device_type, os, browser)
			VALUES (
				${pathname}, ${referrer}, ${sid}, ${visitorHash},
				${country}, ${city}, ${deviceType}, ${os}, ${browser}
			)
		`.catch(() => {})
	}

	const response = await fetch(request)

	if (isNew) {
		response.headers.append('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax`)
	}

	return response
}

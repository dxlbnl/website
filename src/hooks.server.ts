import { redirect } from "@sveltejs/kit";
import { CACHED_ROUTES } from "#lib/server/cached-page.ts";
import { verifyAdminSession } from "#lib/utils/auth.ts";

// Everything below /admin/ needs a session; /admin itself is the login page.
const ADMIN_ROUTES = "/(private)/admin/";

export const handle = async ({ event, resolve }) => {
  // One place that guards every admin page, so a page does not depend on its layout for this.
  if (
    event.route?.id?.startsWith(ADMIN_ROUTES) &&
    !(await verifyAdminSession(event.cookies.get("admin_session")))
  ) {
    redirect(303, "/admin/");
  }

  // A cached page goes to every visitor, so it gets the default. The browser then sets the palette.
  const ownPalette = CACHED_ROUTES.has(event.route?.id) ? undefined : event.cookies.get('dxlb-palette');
  const palette = ownPalette ?? 'phosphor';

  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('<html', `<html data-palette="${palette}"`),
  });

  response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  return response;
};

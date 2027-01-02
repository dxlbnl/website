import type { Handle } from "@sveltejs/kit/hooks";
import { signIn } from "#lib/server/sign-in.ts";

const decorate: Handle = async ({ event, resolve }) => {
  const palette = event.cookies.get('dxlb-palette') ?? 'phosphor';

  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('<html', `<html data-palette="${palette}"`),
  });

  response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  // A page can ask for something stricter, such as the one a sign-in link opens
  if (!response.headers.has("Referrer-Policy")) {
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  return response;
};

// `protect` is the one place that guards everything below /admin/, also pages that are added later.
export const handle: Handle = ({ event, resolve }) =>
  signIn.protect({ event, resolve: (event) => decorate({ event, resolve }) });

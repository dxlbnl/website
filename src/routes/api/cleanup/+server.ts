import { cleanUp } from "#lib/server/retention.ts";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";
import type { RequestHandler } from "./$types";

export const prerender = false;
export const trailingSlash = "ignore";

// Called every day by the cron in vercel.json. It needs no secret: whoever calls it,
// it only removes what had to go anyway.
export const GET: RequestHandler = async ({ request }) => {
  const { blocked } = await rateLimit("cleanup", request);
  if (blocked) return rateLimitedResponse();

  await cleanUp();
  return new Response("OK");
};

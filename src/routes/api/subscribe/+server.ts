import { Resend } from "resend";
import { RESEND_API_KEY, RESEND_SEGMENT_ID } from "$app/env/private";
import { error } from "@sveltejs/kit";
import { z } from "zod";
import type { RequestHandler } from "./$types";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";

const schema = z.object({
  email: z.email(),
  firstName: z.string().max(255).optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const { blocked } = await rateLimit("subscribe", request);
  if (blocked) return rateLimitedResponse();

  const result = schema.safeParse(await request.json());
  if (!result.success) error(400, "Invalid input");
  const { email, firstName } = result.data;

  const resend = new Resend(RESEND_API_KEY);

  const { error: resendError } = await resend.contacts.create({
    email,
    firstName: firstName ?? undefined,
    unsubscribed: false,
    ...RESEND_SEGMENT_ID ? { segments: [{ id: RESEND_SEGMENT_ID }] } : {}
  });

  if (resendError) {
    console.error("[subscribe] Resend error", resendError);
    error(500, "Failed to subscribe");
  }

  return Response.json({ ok: true });
};

import { json, error } from "@sveltejs/kit";
import { z } from "zod";
import { db } from "#lib/server/db/index.ts";
import { shareSessions } from "#lib/server/db/schema.ts";
import { and, eq, lt, or } from "drizzle-orm";
import { SHARE_KEY_HEADER, SHARE_SESSION_TTL_MS } from "#lib/share.ts";
import { guestKey, requestId, roleOf } from "#lib/server/share-key.ts";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";
import type { RequestHandler } from "./$types";

// How a session goes: the guest asks to join with an offer (PUT), the host reads that request and
// approves it with an answer (PATCH), and the guest picks the answer up. Until the approval, the
// guest sees nothing of the connection of the host.

async function load(id: string, request: Request) {
  const expiredBefore = new Date(Date.now() - SHARE_SESSION_TTL_MS);
  await db.delete(shareSessions).where(lt(shareSessions.createdAt, expiredBefore));

  const [session] = await db.select().from(shareSessions).where(eq(shareSessions.id, id)).limit(1);
  if (!session) error(404, "Session not found");

  const key = request.headers.get(SHARE_KEY_HEADER);
  const role = roleOf(key, session);
  if (key && !role) error(403, "This key is no longer valid");
  return { session, role };
}

export const GET: RequestHandler = async ({ params, request }) => {
  const { session, role } = await load(params.id, request);

  if (role === "host") {
    const isOpen = session.offer && !session.approved && !session.denied;
    return json({
      request: isOpen
        ? {
            id: requestId(session.offer),
            offer: session.offer,
            peerName: session.peerName,
            deviceId: session.guestDeviceId,
          }
        : null,
      declined: session.denied && !session.offer,
    });
  }
  if (role === "guest") {
    return json({
      approved: session.approved,
      denied: session.denied,
      answer: session.approved ? session.answer : null,
    });
  }
  return json({ hostName: session.hostName, hostDeviceId: session.hostDeviceId });
};

const joinSchema = z.object({
  offer: z.string().min(10).max(65_536),
  peerName: z.string().max(64).default("Guest"),
  deviceId: z.string().min(10).max(36).optional(),
});
const declineSchema = z.object({ decline: z.literal(true), deviceId: z.string() });

/** A guest asks to join, or an invited device declines. */
export const PUT: RequestHandler = async ({ params, request }) => {
  const { blocked } = await rateLimit("share", request);
  if (blocked) return rateLimitedResponse();

  const { session } = await load(params.id, request);
  const body = await request.json().catch(() => null);

  const decline = declineSchema.safeParse(body);
  if (decline.success) {
    if (!session.targetDeviceId || session.targetDeviceId !== decline.data.deviceId) {
      error(403, "This session is directed to another device");
    }
    await db
      .update(shareSessions)
      .set({ denied: true })
      .where(and(eq(shareSessions.id, params.id), eq(shareSessions.offer, "")));
    return json({ ok: true });
  }

  const result = joinSchema.safeParse(body);
  if (!result.success) error(400, "Invalid input");
  const { offer, peerName, deviceId } = result.data;

  if (session.targetDeviceId && session.targetDeviceId !== deviceId) {
    error(403, "This session is directed to another device");
  }
  if (session.approved) error(409, "Session already connected");

  // The condition is in the update, so of two guests at the same moment only one gets in.
  const taken = await db
    .update(shareSessions)
    .set({ offer, peerName, guestDeviceId: deviceId ?? null, answer: null, denied: false })
    .where(
      and(
        eq(shareSessions.id, params.id),
        eq(shareSessions.approved, false),
        or(eq(shareSessions.offer, ""), eq(shareSessions.denied, true)),
      ),
    )
    .returning({ id: shareSessions.id });
  if (taken.length === 0) error(409, "Session busy — another guest is awaiting approval");

  return json({ key: guestKey(params.id, offer) });
};

const decisionSchema = z.union([
  z.object({
    requestId: z.string(),
    approved: z.literal(true),
    answer: z.string().min(10).max(65_536),
  }),
  z.object({ requestId: z.string(), denied: z.literal(true) }),
]);

/** The host approves or denies the request it has on screen. */
export const PATCH: RequestHandler = async ({ params, request }) => {
  const { session, role } = await load(params.id, request);
  if (role !== "host") error(403, "Only the host can do this");

  const result = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) error(400, "Invalid input");
  if (!session.offer || requestId(session.offer) !== result.data.requestId) {
    error(409, "This guest is no longer waiting");
  }

  const decided = await db
    .update(shareSessions)
    .set(
      "answer" in result.data ? { approved: true, answer: result.data.answer } : { denied: true },
    )
    .where(
      and(
        eq(shareSessions.id, params.id),
        eq(shareSessions.offer, session.offer),
        eq(shareSessions.approved, false),
        eq(shareSessions.denied, false),
      ),
    )
    .returning({ id: shareSessions.id });
  if (decided.length === 0) error(409, "This guest is no longer waiting");

  return json({ ok: true });
};

/** The host ends the session, or a waiting guest withdraws its request. */
export const DELETE: RequestHandler = async ({ params, request }) => {
  const { session, role } = await load(params.id, request);
  if (role === "host") {
    await db.delete(shareSessions).where(eq(shareSessions.id, params.id));
  } else if (role === "guest") {
    await db
      .update(shareSessions)
      .set({ offer: "", peerName: null, guestDeviceId: null, denied: false })
      .where(
        and(
          eq(shareSessions.id, params.id),
          eq(shareSessions.offer, session.offer),
          eq(shareSessions.approved, false),
        ),
      );
  } else {
    error(403, "Only the host or the guest can do this");
  }
  return json({ ok: true });
};

import { error } from "@sveltejs/kit";
import { z } from "zod";
import { db } from "#lib/server/db/index.ts";
import { shareSessions } from "#lib/server/db/schema.ts";
import { and, eq, lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { SHARE_SESSION_TTL_MS } from "#lib/share.ts";
import type { RequestHandler } from "./$types";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";

const schema = z.object({
  offer: z.string().min(10),
  hostName: z.string().max(64).default("Host"),
  hostDeviceId: z.string().min(10).optional(),
  targetDeviceId: z.string().min(10).optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const { blocked } = await rateLimit("share", request);
  if (blocked) return rateLimitedResponse();

  const result = schema.safeParse(await request.json());
  if (!result.success) error(400, "Invalid input");

  const expiredBefore = new Date(Date.now() - SHARE_SESSION_TTL_MS);
  await db.delete(shareSessions).where(lt(shareSessions.createdAt, expiredBefore));

  if (result.data.hostDeviceId && result.data.targetDeviceId) {
    await db
      .delete(shareSessions)
      .where(
        and(
          eq(shareSessions.hostDeviceId, result.data.hostDeviceId),
          eq(shareSessions.targetDeviceId, result.data.targetDeviceId),
        ),
      );
  }

  const id = nanoid(8);
  const ip = request.headers.get("x-forwarded-for") || "127.0.0.1";

  await db.insert(shareSessions).values({
    id,
    offer: result.data.offer,
    hostName: result.data.hostName,
    hostDeviceId: result.data.hostDeviceId,
    targetDeviceId: result.data.targetDeviceId,
    ip,
  });

  return Response.json({ id });
};

export const DELETE: RequestHandler = async ({ request }) => {
  const { hostDeviceId, id } = (await request.json()) as { hostDeviceId: string; id?: string };
  if (!hostDeviceId) error(400, "Missing hostDeviceId");

  // With an id only that session ends, so a second tab of the same device keeps its own.
  const own = eq(shareSessions.hostDeviceId, hostDeviceId);
  await db.delete(shareSessions).where(id ? and(own, eq(shareSessions.id, id)) : own);
  return Response.json({ ok: true });
};

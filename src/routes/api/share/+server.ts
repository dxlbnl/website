import { json, error } from "@sveltejs/kit";
import { z } from "zod";
import { db } from "#lib/server/db/index.ts";
import { shareSessions } from "#lib/server/db/schema.ts";
import { lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { SHARE_SESSION_TTL_MS } from "#lib/share.ts";
import { hostKey } from "#lib/server/share-key.ts";
import type { RequestHandler } from "./$types";
import { rateLimit, rateLimitedResponse } from "#lib/server/ratelimit.ts";

const schema = z.object({
  hostName: z.string().max(64).default("Host"),
  hostDeviceId: z.string().min(10).max(36).optional(),
  targetDeviceId: z.string().min(10).max(36).optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const { blocked } = await rateLimit("share", request);
  if (blocked) return rateLimitedResponse();

  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success) error(400, "Invalid input");

  const expiredBefore = new Date(Date.now() - SHARE_SESSION_TTL_MS);
  await db.delete(shareSessions).where(lt(shareSessions.createdAt, expiredBefore));

  const id = nanoid(8);
  await db.insert(shareSessions).values({
    id,
    offer: "", // filled by the guest that asks to join
    hostName: result.data.hostName,
    hostDeviceId: result.data.hostDeviceId,
    targetDeviceId: result.data.targetDeviceId,
    ip: request.headers.get("x-forwarded-for") || "127.0.0.1",
  });

  return json({ id, key: hostKey(id) });
};

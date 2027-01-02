import { error } from "@sveltejs/kit";
import { db } from "#lib/server/db/index.ts";
import { shareSessions } from "#lib/server/db/schema.ts";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { SHARE_SESSION_TTL_MS } from "#lib/share.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, request }) => {
  const forDevice = url.searchParams.get("for");
  if (!forDevice || forDevice.length < 10) error(400, "Invalid device ID");

  const clientIp = request.headers.get("x-forwarded-for") || "127.0.0.1";
  const expiredBefore = new Date(Date.now() - SHARE_SESSION_TTL_MS);

  const freshAndOpen = and(isNull(shareSessions.answer), eq(shareSessions.denied, false), gt(shareSessions.createdAt, expiredBefore));

  // Only a session meant for this device is an invite. Others on the network are in `nearby`.
  const directedInvite = await db
    .select({ id: shareSessions.id, hostName: shareSessions.hostName, hostDeviceId: shareSessions.hostDeviceId })
    .from(shareSessions)
    .where(and(eq(shareSessions.targetDeviceId, forDevice!), freshAndOpen))
    .limit(1);

  const invite = directedInvite[0] ?? null;

  // Find a session we are hosting that is still active/pending
  const hosting = await db
    .select({
      id: shareSessions.id,
      peerName: shareSessions.peerName,
      hasAnswer: shareSessions.answer,
    })
    .from(shareSessions)
    .where(
      and(
        eq(shareSessions.hostDeviceId, forDevice!),
        eq(shareSessions.approved, false),
        eq(shareSessions.denied, false),
        gt(shareSessions.createdAt, expiredBefore),
      ),
    )
    .limit(1);

  // Find "Nearby" sessions (same IP, public, not yet answered, not denied/cancelled)
  const nearby = await db
    .select({
      id: shareSessions.id,
      hostName: shareSessions.hostName,
      hostDeviceId: shareSessions.hostDeviceId,
    })
    .from(shareSessions)
    .where(
      and(
        eq(shareSessions.ip, clientIp),
        isNull(shareSessions.targetDeviceId),
        isNull(shareSessions.answer),
        eq(shareSessions.denied, false),
        gt(shareSessions.createdAt, expiredBefore),
      ),
    )
    .orderBy(desc(shareSessions.createdAt))
    .limit(3);

  return Response.json({
    invite,
    hosting: hosting[0] ?? null,
    nearby: nearby.filter((n) => n.hostDeviceId !== forDevice),
  });
};

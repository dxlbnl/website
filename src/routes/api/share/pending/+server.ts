import { json, error } from "@sveltejs/kit";
import { db } from "#lib/server/db/index.ts";
import { shareSessions } from "#lib/server/db/schema.ts";
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { SHARE_SESSION_TTL_MS } from "#lib/share.ts";
import type { RequestHandler } from "./$types";

const columns = {
  id: shareSessions.id,
  hostName: shareSessions.hostName,
  hostDeviceId: shareSessions.hostDeviceId,
};

export const GET: RequestHandler = async ({ url, request }) => {
  const forDevice = url.searchParams.get("for");
  if (!forDevice || forDevice.length < 10) error(400, "Invalid device ID");

  const clientIp = request.headers.get("x-forwarded-for") || "127.0.0.1";
  const fresh = gt(shareSessions.createdAt, new Date(Date.now() - SHARE_SESSION_TTL_MS));
  const noGuest = eq(shareSessions.offer, "");

  // Only a session meant for this device is an invite. Others on the network are in `nearby`.
  const [invite] = await db
    .select(columns)
    .from(shareSessions)
    .where(
      and(
        eq(shareSessions.targetDeviceId, forDevice),
        noGuest,
        eq(shareSessions.denied, false),
        fresh,
      ),
    )
    .orderBy(desc(shareSessions.createdAt))
    .limit(1);

  // Open sessions from the same address. After a denied guest the next one is welcome again.
  const nearby = await db
    .select(columns)
    .from(shareSessions)
    .where(
      and(
        eq(shareSessions.ip, clientIp),
        isNull(shareSessions.targetDeviceId),
        or(noGuest, eq(shareSessions.denied, true)),
        fresh,
      ),
    )
    .orderBy(desc(shareSessions.createdAt))
    .limit(3);

  return json({
    invite: invite ?? null,
    nearby: nearby.filter((n) => n.hostDeviceId !== forDevice),
  });
};

import { describe, it, expect, vi } from "vitest";
import { isRedirect, type RequestEvent } from "@sveltejs/kit";

vi.mock("$app/env/private", () => ({ ADMIN_TOKEN: "test-token" }));

import { handle } from "./hooks.server";
import { createAdminSession } from "#lib/utils/auth.ts";

async function request(routeId: string, session?: string) {
  const resolve = vi.fn(async () => new Response("ok"));
  const event = {
    route: { id: routeId },
    cookies: { get: (name: string) => (name === "admin_session" ? session : undefined) },
  } as unknown as RequestEvent;

  let thrown: unknown;
  try {
    await handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
  } catch (err) {
    thrown = err;
  }
  return { thrown, resolve };
}

describe("admin guard in handle", () => {
  it.each([
    "/(private)/admin/orders",
    "/(private)/admin/products",
    "/(private)/admin/analytics",
    "/(private)/admin/mailings",
    "/(private)/admin/mailings/[slug]",
  ])("redirects %s to the login page without running any load", async (routeId) => {
    for (const session of [undefined, "forged.0000"]) {
      const { thrown, resolve } = await request(routeId, session);
      expect(isRedirect(thrown) && thrown.location).toBe("/admin/");
      expect(resolve).not.toHaveBeenCalled();
    }
  });

  it("lets a valid session through", async () => {
    const { thrown, resolve } = await request("/(private)/admin/orders", await createAdminSession());
    expect(thrown).toBeUndefined();
    expect(resolve).toHaveBeenCalledOnce();
  });

  it.each(["/(private)/admin", "/(console)/notes"])("leaves %s open", async (routeId) => {
    const { thrown, resolve } = await request(routeId);
    expect(thrown).toBeUndefined();
    expect(resolve).toHaveBeenCalledOnce();
  });
});

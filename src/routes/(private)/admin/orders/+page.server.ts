import { db } from "#lib/server/db/index.ts";
import { fulfillmentStatusEnum, orders } from "#lib/server/db/schema.ts";
import { fail } from "@sveltejs/kit";
import { desc, eq } from "drizzle-orm";
import type { Actions, PageServerLoad } from "./$types";

export const prerender = false;

export const load: PageServerLoad = async () => {
  const rows = await db.select().from(orders).orderBy(desc(orders.createdAt));
  return {
    orders: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
};

export const actions = {
  fulfillment: async ({ request }) => {
    const form = await request.formData();
    const id = Number(form.get("id"));
    const fulfillmentStatus = fulfillmentStatusEnum.enumValues.find(
      (value) => value === form.get("fulfillmentStatus"),
    );
    if (!Number.isInteger(id) || id < 1 || !fulfillmentStatus) {
      return fail(400, { message: "Unknown order or status" });
    }

    const saved = await db
      .update(orders)
      .set({ fulfillmentStatus })
      .where(eq(orders.id, id))
      .returning({ id: orders.id });
    if (saved.length === 0) return fail(404, { message: "This order does not exist" });
  },
} satisfies Actions;

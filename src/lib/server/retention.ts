import { isNotNull, lt, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import { emailOpens, pageviews } from "$lib/server/db/schema";

// The privacy policy promises this period: change both together.
const expired = sql`now() - interval '12 months'`;

/** Deletes old visits and newsletter opens, and empties addresses stored with opens before 2027. */
export async function cleanUp(): Promise<void> {
  await db.delete(pageviews).where(lt(pageviews.visitedAt, expired));
  await db.delete(emailOpens).where(lt(emailOpens.openedAt, expired));
  await db
    .update(emailOpens)
    .set({ recipientEmail: null })
    .where(isNotNull(emailOpens.recipientEmail));
}

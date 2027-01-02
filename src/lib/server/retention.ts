import { isNotNull, lt, sql } from "drizzle-orm";
import { db } from "#lib/server/db/index.ts";
import { emailOpens, pageviews } from "#lib/server/db/schema.ts";

// The privacy policy promises this period: change both together.
const expired = sql`now() - interval '2 years'`;

/** Deletes old visits and newsletter opens, and empties addresses stored with opens before 2027. */
export async function cleanUp(): Promise<void> {
  await db.delete(pageviews).where(lt(pageviews.visitedAt, expired));
  await db.delete(emailOpens).where(lt(emailOpens.openedAt, expired));
  await db
    .update(emailOpens)
    .set({ recipientEmail: null })
    .where(isNotNull(emailOpens.recipientEmail));
}

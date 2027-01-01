import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { DATABASE_URL } from "$app/env/private";
import * as schema from "./schema.ts";

// allowExitOnIdle: the build also queries, and must not wait for an idle connection.
const pool = new Pool({ connectionString: DATABASE_URL, max: 5, allowExitOnIdle: true });
// An idle connection that breaks must not take the process down.
pool.on("error", (err) => console.error("[db] idle connection failed", err));
// Lets Vercel close idle connections before it pauses a function.
attachDatabasePool(pool);

export const db = drizzle(pool, { schema });

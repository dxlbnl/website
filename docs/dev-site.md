# Dev site and databases

The live site, the dev site and your own computer each use their own database. Nothing you try out may reach the live one.

| Where           | Database                    | Set in                                |
| --------------- | --------------------------- | ------------------------------------- |
| Live site       | The live Neon database      | Vercel, environment Production        |
| Dev site        | A separate Neon database    | Vercel, environment Preview           |
| Your computer   | A local Postgres            | `.env`                                |
| GitHub checks   | An empty Postgres, each run | `.github/workflows/ci.yml`            |

The dev site is the preview that Vercel makes of every branch.

## Set up the dev site once

1. Make a new, empty database in Neon. Do not branch the live one: that copies orders and addresses.
2. In Vercel, set `DATABASE_URL` for Preview to that database. Production keeps its own value.
3. Give Preview its own test values too: the Stripe keys of test mode, and a Resend segment with only your own address. Otherwise a mailing sent from the dev site goes to the real list.
4. Create the tables: `DATABASE_URL=<dev database> pnpm db:migrate`.

## Migrations

The first migration describes the tables that the live database already has, and skips what exists. The live database does not know migrations yet, so run `pnpm db:migrate` there once before the first change to a table, with Dexter's go-ahead.

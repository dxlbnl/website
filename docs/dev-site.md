# Dev site and databases

The live site, the dev site and your own computer each use their own database. Nothing you try out may reach the live one.

| Where           | Database                    | Set in                                |
| --------------- | --------------------------- | ------------------------------------- |
| Live site       | The live Neon database      | Vercel, environment Production        |
| Dev site        | The Neon branch `development` | Vercel, environment Preview           |
| Your computer   | A local Postgres            | `.env`                                |
| GitHub checks   | An empty Postgres, each run | `.github/workflows/ci.yml`            |

The dev site is the preview that Vercel makes of every branch.

## Set up the dev site once

1. In Neon, make a branch `development` of the live database with **Schema only**, and turn automatic deletion off. A normal branch also copies orders and addresses, so do not use that.
2. In Vercel, set `DATABASE_URL` for Preview to that branch. The live value is for Production only.
3. Give Preview its own test values too: the Stripe keys of test mode, and a Resend segment with only your own address. Otherwise a mailing sent from the dev site goes to the real list.
4. Add the tables the live database does not have yet: `DATABASE_URL=<dev branch> pnpm db:migrate`. Do this again for every new migration.

## Migrations

The first migration describes the tables that the live database already has, and skips what exists. The live database does not know migrations yet, so run `pnpm db:migrate` there once before the first change to a table, with Dexter's go-ahead.

## Packages

Everything under `@dxlbnl` comes from GitHub Packages, which asks for a token, also to read. `.npmrc` in this repository only says where the packages are. The token stays out of it.

Make a classic token with only the right `read:packages`. Put these two lines in `~/.npmrc` on your computer, in the variable `NPM_RC` on Vercel (all environments), and in the Actions secret `NPM_RC` on GitHub:

```ini
@dxlbnl:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<token>
```

## Signing in

`/admin/` opens with a link by email. Vercel needs `AUTH_SECRET` (`openssl rand -base64 32`) and `OWNERS` (the addresses that may sign in). Give Preview its own secret. The tables have to exist before the site with this login goes live, otherwise nobody can sign in.

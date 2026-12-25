# Belle Puzzles website

The hunt workspace connects a team's puzzles, sheets, and Discord channels.
Sign in with a Discord account that belongs to the hunt's server. The public
pages and logic puzzle solvers don't require an account.
For a tour, see [solving with Belle](https://belle-puzzles.com/about) or
[setting up a hunt](https://belle-puzzles.com/about/setup).

## Run locally

Start with the [workspace build](../../README.md#build-from-a-clean-checkout):
Vite imports the built solver and model packages and reads the Penpa submodule
even if you never open a diagram. Run the commands below from the repository root.

### Public solvers only

Run `pnpm --filter @belle-puzzles/site exec vite` and open
<http://localhost:5173/solvers>. Solving runs in the browser; no bot,
database, or Discord credentials are needed.

### Hunt workspace with local services

1. Start the [test bot and document service](../bot/README.md#run-on-a-test-server).
2. Set `VITE_BELLE_BOT_CLIENT_ID` in `packages/site/.env.local-postgres.local`
   to your test Discord application ID. Register `http://localhost:9000` as
   its OAuth redirect and include that origin in the service's
   `PUZZLEHUNT_ALLOWED_ORIGINS`. Never put bot tokens, service credentials, or
   database URLs in a `VITE_` variable; Vite exposes those values to the browser.
3. Run `pnpm --filter @belle-puzzles/site start:local-postgres` and open
   <http://localhost:9000>. The emulator serves the site; the browser contacts
   the local bot on port 3000 and document service on 3001. Use the test
   server's `/create` command if it has no active hunt.

### Local UI with the deployed services

**Edits affect the production hunt.** To use the deployed bot and database,
run `pnpm --filter @belle-puzzles/site start` and open <http://localhost:9000>.
The [checked-in configuration](.env) selects the combined host. To use a
different deployment, set `VITE_COMBINED_HOST_ORIGIN` in
`packages/site/.env.remote-bot.local` to its HTTPS origin and make sure it
allows the local site's origin and Discord application.

## Build and test

Run `pnpm --filter @belle-puzzles/site build` or `pnpm --filter @belle-puzzles/site test`.
Production builds use the same host defaults; override them in
`packages/site/.env.combined-host.local` or the build environment.

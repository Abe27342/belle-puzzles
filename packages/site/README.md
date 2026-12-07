# Belle Puzzles Website

## Public logic puzzle solvers

The public `/solvers/:puzzle` route provides a client-side logic puzzle solver
powered by Z3. Puzzle input and solving stay in the browser.
Solver input and output use a self-hosted copy of [Monaspace Neon Regular](https://github.com/githubnext/monaspace/tree/f31794b6e9e65698a062262e2f826f679dcb7070)
to align grid symbols, with a system monospace fallback. The [font license](./public/fonts/monaspace/LICENSE.txt) ships alongside the webfont.

For solver-only development, run `pnpm --filter @belle-puzzles/site exec vite`
and open `http://localhost:5173/solvers`. No bot, login, or deployment settings
are needed. Initialize the Penpa submodule first (see below).

## Use the deployed combined host

Run `pnpm start` from `packages/site` (or `pnpm --filter @belle-puzzles/site start`
from the repository root), then open `http://localhost:9000`. This runs the website
locally against the live PostgreSQL service configured in [`.env.remote-bot`](./.env.remote-bot).
**Edits affect the production hunt.** No local database is needed. To point this
command elsewhere, set `VITE_COMBINED_HOST_ORIGIN` in `.env.remote-bot.local`.

For `start:combined-host`, `build`, and `build:combined-host`, set the origin
in `packages/site/.env.combined-host.local` (ignored by Git) or the build environment:

```dotenv
VITE_COMBINED_HOST_ORIGIN=https://your-app.example.org
```

The public Discord client ID comes from the checked-in [`.env`](./.env).
Use a bare HTTPS origin without credentials, path, query, or fragment. The site
requests guild metadata from that origin and opens the document service under
`/puzzlehunt` on the same host. Register the website's origin (`http://localhost:9000`
when developing locally) as a Discord OAuth redirect and add it to the host's
`PUZZLEHUNT_ALLOWED_ORIGINS`. For guild discovery, set `DISCORD_TOKEN` on
`site-api` (`Values.DISCORD_TOKEN` in `packages/site-api/local.settings.json` locally).

- **Build:** `pnpm --filter @belle-puzzles/site build`. A missing or malformed host origin fails the build. CI supplies a placeholder origin for its build check only.

## Local development

For a local bot and document service, use `local-postgres` development mode on a loopback HTTP page.

`packages/site/.env.local-postgres` supplies
`VITE_BELLE_BOT_BASE_URL=http://localhost:3000` and
`VITE_PUZZLEHUNT_SERVICE_BASE_URL=http://localhost:3001`. Both API URLs must
be loopback HTTP **origins**, without paths, credentials, query strings, or
fragments. Never put `DATABASE_URL`, `DISCORD_TOKEN`, or
`PUZZLEHUNT_SERVICE_TOKEN` in a `VITE_` variable.

With the local bot and puzzlehunt service configured and running, start the site
from the repository root:

```powershell
pnpm --filter @belle-puzzles/site start:local-postgres
```

Use **http://localhost:9000**, not Vite's port directly. The script runs Vite on
5173 behind the SWA emulator on 9000 and starts the `site-api` Azure Functions.
Register `http://localhost:9000` as the local Discord application's OAuth redirect.
Use that same application's ID for the site, bot `CLIENT_ID`, and service
`VITE_BELLE_BOT_CLIENT_ID`. The VS Code launch target allows the site's
`http://localhost:9000` origin. If starting the service manually, set
`PUZZLEHUNT_ALLOWED_ORIGINS=http://localhost:9000` in the root `.env`. In the ignored
`packages/site-api/local.settings.json`, `Values.DISCORD_TOKEN` must be the same
**local** bot's token so server discovery finds the right guilds.

See [the bot's PostgreSQL settings](../bot/README.md#postgresql-hunts) for
guild routing, the loopback database/service, and server-only credentials.
For tips on debugging `site-api`, see the
[SWA local development guide](https://learn.microsoft.com/en-us/azure/static-web-apps/local-development).
Create the hunt through Discord `/create` and its
first root round with `/add_round`; there is no browser creation/root-round flow.

### Refreshing and saving

The site opens the active PostgreSQL hunt for the guild in the URL. The open hunt
updates live, including solves and newly provisioned channels and spreadsheets.
The browser keeps the latest committed snapshot per account, service, guild, and
hunt in IndexedDB for seven days. Reopening asks the service for changes since
that revision before displaying the hunt; the cache does not provide offline
access. Logout clears the account's saved hunts. If storage is unavailable or
the snapshot has expired, the site opens the hunt with a full read instead.

Valid edits appear immediately and the dialog closes. The hunt page shows save
status. If the service rejects an edit, the change is undone and the reason is
shown. If the save can't be confirmed, the change stays visible: use **Retry save**
to retry the original command rather than submitting the edit again.

Pending edits block in-app navigation/logout and warn before closing or reloading
the tab. **Keep the hunt open** to retry an uncertain save. The retry is kept
only in the open model; it does not survive a reload, logout, or switch to
another hunt. Reopening reads the server's state.

## Penpa solution diagrams

If you are testing logic puzzle diagrams, the penpa submodule must be cloned.
Before running, testing, or building the site, run `git submodule update --init`
from the repository root, or clone with `--recurse-submodules`.

## TODO

-   Improve puzzle page TreeView performance, right now rerendering behavior is quite egregious (and now that backing data format is tree-based, could actually get pretty efficient incremental inval without too much work)
-   Improve tab navigation on modal editor. May want to use dialog FAST component instead.
-   Improve overall setup running against local server + local bot instance.

# Belle Puzzles Website

The hunt viewer requires only a Discord account. The **Account** menu shows the
connected Discord profile and lets you sign out of Belle. Public pages and
logic puzzle solvers do not require sign-in.

An open hunt pauses live updates when the browser goes offline or the tab has
been hidden for one minute. When the tab is visible and online again, it keeps
the current document and pending edits, and catches up on missed revisions.
Reconnection starts immediately, but the site waits half a second before
showing a progress notice so quick recoveries stay quiet. Offline and failure
notices appear immediately.

## Public logic puzzle solvers

The public `/solvers/:puzzle` route provides a client-side logic puzzle solver
powered by Z3. Puzzle input and solving stay in the browser.
Solver input and output use a self-hosted copy of [Monaspace Neon Regular](https://github.com/githubnext/monaspace/tree/f31794b6e9e65698a062262e2f826f679dcb7070)
to align grid symbols, with a system monospace fallback. The [font license](./public/fonts/monaspace/LICENSE.txt) ships alongside the webfont.

For solver-only development, run `pnpm --filter @belle-puzzles/site exec vite`
and open `http://localhost:5173/solvers`. No bot, login, or deployment settings
are needed. Initialize the Penpa submodule first (see below).

### Debugging with Vite

When diagnosing a browser error in local development, set
[`server.forwardConsole`](https://vite.dev/config/server-options#server-forwardconsole)
to `true` in [the site config](./vite.config.ts). Browser warnings, errors,
and uncaught exceptions then show up in the same terminal as Vite. This is a
dev-server feature, not a way to send browser logs to Azure.

After upgrading Vite, run `pnpm --filter @belle-puzzles/site start:local-postgres`,
open `http://localhost:9000`, and reload. The home page should render both times
without a storage error. This checks Redux rehydration with Vite's browser
dependency optimizer, which the persistence unit test doesn't exercise.

Vite 8 also supports [`resolve.tsconfigPaths`](https://vite.dev/config/shared-options#resolve-tsconfigpaths).
If we introduce TypeScript path aliases, enabling this lets Vite use the same
map without a second alias list or a plugin. The current workspace package
imports don't need it.

## Use the deployed combined host

Run `pnpm start` from `packages/site` (or `pnpm --filter @belle-puzzles/site start`
from the repository root), then open `http://localhost:9000`. This runs the website
locally against the live PostgreSQL service configured in [`.env`](./.env).
**Edits affect the production hunt.** No local database is needed. To point this
command elsewhere, set `VITE_COMBINED_HOST_ORIGIN` in `.env.remote-bot.local`.

`pnpm build` at the repository root, and the site's `start:combined-host`,
`build`, and `build:combined-host` commands use the same checked-in origin by
default. To target a different host, override it in `packages/site/.env.combined-host.local`
(ignored by Git) or in the build environment:

```dotenv
VITE_COMBINED_HOST_ORIGIN=https://your-app.example.org
```

The public Discord client ID comes from the checked-in [`.env`](./.env).
Use a bare HTTPS origin without credentials, path, query, or fragment. The site
lists shared servers with `GET /api/discord/userId/mutualGuilds` at the configured
bot origin, using the signed-in user's Discord OAuth bearer. Each entry contains
the guild ID, name, and nullable icon hash. The picker loads icons directly from
Discord's public CDN without the bearer token. Opening a hunt requests guild
metadata from the bot and opens the document service under `/puzzlehunt` on the
same host. Register the website's origin (`http://localhost:9000`
when developing locally) as a Discord OAuth redirect and add it to the host's
`PUZZLEHUNT_ALLOWED_ORIGINS`. The static site needs no bot token.

-   **Build just the site:** `pnpm --filter @belle-puzzles/site build`. An explicitly empty or malformed origin still fails validation.

## Local development

### Styling pages

All pages share the FAST [surface tokens](../ui/src/surfaceTokens.ts).
Use `--site-canvas` for the page, `--site-panel` for embedded lists, and
`--site-popup` for floating menus. A hovered row changes fill; a selected row
keeps its accent marker even on hover. Use `--site-action-hover` for a button
inside a row and `--site-focus-stroke` for the keyboard outline. Apply tokens
where the component paints: for example, the tree item owns its shadow row,
not the page containing the tree. Use `--site-placeholder` for loading skeletons.
Check nested states in both themes.

### Running against local services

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
5173 behind the SWA emulator on 9000 for static hosting; API calls
go directly to the configured bot and document service.
Register `http://localhost:9000` as the local Discord application's OAuth redirect.
Use that same application's ID for the site, bot `CLIENT_ID`, and service
`VITE_BELLE_BOT_CLIENT_ID`. The VS Code launch target allows the site's
`http://localhost:9000` origin. If starting the service manually, set
`PUZZLEHUNT_ALLOWED_ORIGINS=http://localhost:9000` in the root `.env`.

See [the bot's PostgreSQL settings](../bot/README.md#postgresql-hunts) for
guild routing, the loopback database/service, and server-only credentials.
Create the hunt through Discord `/create`. Use **Add top-level round** on the
hunt overview (even when it is empty), or use `/add_round` in Discord. On
narrow screens, **Hunt options** contains this action, the Drive and Discord
links, the view switch, and the **Show solved puzzles** checkbox. The same
checkbox is available in the workspace's **Switch puzzle** dialog. Uncheck it
in either place to hide solved puzzles from both the overview and the switcher,
including search results and recent status changes. Round rows remain available,
and the browser remembers the setting.

### Refreshing and saving

The site opens the active PostgreSQL hunt for the guild in the URL. The open hunt
updates live, including solves and newly provisioned channels and spreadsheets.

Valid edits appear immediately and the dialog closes. The hunt page shows save
status. If the service rejects an edit, the change is undone and the reason is
shown. If the save can't be confirmed, the change stays visible: use **Retry save**
to retry the original command rather than submitting the edit again.

Click **…** or right-click a hunt row to open its actions menu.
Click the space between a puzzle's name and **…** to open the Solve dialog, even if it has no answer or status yet.
On a round, clicking the name or the space beside it expands or collapses its children.
To move an item, choose **Manage round** or **Manage puzzle**, then **Parent** under **Change...**.
Choose a destination by its round path, or **Top level** for a nested round.
To add several puzzles or rounds, use **Add another row** or paste two spreadsheet
columns (name, URL) into an empty name field. Review the rows and submit the
batch once; pasting by itself does not change the hunt.
The website rejects puzzle adds (including batches) and moves that would leave
more than 45 puzzles directly in the destination round. Nested puzzles do not
count toward that limit, and it does not restrict adding or moving rounds.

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

# Belle Puzzles Website

## Public logic puzzle solvers

The public `/solvers/:puzzle` route provides a client-side logic puzzle solver
powered by Z3. Puzzle input and solving stay in the browser.
Solver input and output use a self-hosted copy of [Monaspace Neon Regular](https://github.com/githubnext/monaspace/tree/f31794b6e9e65698a062262e2f826f679dcb7070)
to align grid symbols, with a system monospace fallback. The [font license](./public/fonts/monaspace/LICENSE.txt) ships alongside the webfont.

## Use the deployed combined host

Set these in `packages/site/.env.combined-host.local` or the CI build environment:

```dotenv
VITE_COMBINED_HOST_ORIGIN=https://your-app.example.org
VITE_BELLE_BOT_CLIENT_ID=<Discord application ID configured on the combined host>
```

Register the website's origin (`http://localhost:9000` locally) as a Discord OAuth redirect
and add it to the host's `PUZZLEHUNT_ALLOWED_ORIGINS`. For guild discovery, set `DISCORD_TOKEN`
on `site-api` (`Values.DISCORD_TOKEN` in `packages/site-api/local.settings.json` locally).

- **Run locally:** `pnpm --filter @belle-puzzles/site start:combined-host`, then open `http://localhost:9000`. Edits affect the deployed database.
- **Build:** `pnpm --filter @belle-puzzles/site build:combined-host`.

## Local PostgreSQL hunts (opt-in)

For a local bot and document service, use `local-postgres` development mode on a loopback HTTP page.

Create `packages/site/.env.local-postgres.local` (ignored by Git) with:

```dotenv
VITE_BELLE_BOT_CLIENT_ID=<the local bot's CLIENT_ID>
```

`packages/site/.env.local-postgres` supplies
`VITE_BELLE_BOT_BASE_URL=http://localhost:3000`,
`VITE_PUZZLEHUNT_SERVICE_BASE_URL=http://localhost:3001`, and the existing local
Fluid fallback. Both API URLs must be loopback HTTP **origins**, without paths,
credentials, query strings, or fragments. Never put `DATABASE_URL`, `DISCORD_TOKEN`, or
`PUZZLEHUNT_SERVICE_TOKEN` in a `VITE_` variable.

With the local bot and puzzlehunt service configured and running, start the site
from the repository root:

```powershell
pnpm --filter @belle-puzzles/site start:local-postgres
```

Use **http://localhost:9000**, not Vite's port directly. The script runs Vite on
5173 behind the SWA emulator on 9000 and starts the `site-api` Azure Functions.
The existing SWA/Microsoft and Discord OAuth login shell remains. Register
`http://localhost:9000` as the local Discord application's OAuth redirect.
Use that same application's ID for the site, bot `CLIENT_ID`, and service
`VITE_BELLE_BOT_CLIENT_ID`. The VS Code launch target allows the site's
`http://localhost:9000` origin. If starting the service manually, set
`PUZZLEHUNT_ALLOWED_ORIGINS=http://localhost:9000` in the root `.env`. In the ignored
`packages/site-api/local.settings.json`, `Values.DISCORD_TOKEN` must be the same
**local** bot's token so server discovery finds the right guilds. The
`FLUID_RELAY_KEY` is needed only for remote Fluid hunts, not local PostgreSQL hunts.

See [the bot's opt-in settings](../bot/README.md#local-postgresql-bot-opt-in) for
`POSTGRES_HUNT_GUILD_IDS`, `GUILD_ALLOW_LIST`, the loopback database/service,
and server-only credentials. Create the hunt through Discord `/create` and its
first root round with `/add_round`; there is no browser creation/root-round flow.
The persistent full-stack VS Code launch recipe is a separate layer.

### Refreshing and saving

The site opens the active hunt for the guild in the URL, using the same cached
bot lookup for both backends. The open hunt updates live, including solves and
newly provisioned channels and spreadsheets.

Valid edits appear immediately and the dialog closes. The hunt page shows save
status. If the service rejects an edit, the change is undone and the reason is
shown. If the save can't be confirmed, the change stays visible: use **Retry save**
to retry the original command rather than submitting the edit again.

Pending edits block in-app navigation/logout and warn before closing or reloading
the tab. **Keep the hunt open** to retry an uncertain save. The retry is kept
only in the open model; it does not survive a reload, logout, or switch to
another hunt. Reopening reads the server's state.

## Running against a local belle-bot

TODO: restore this flow

First, add the bot to a test server and create a new puzzlehunt (TODO: Make an easy workflow for the bot
to create a local file; don't want the deployed bot responding to commands run on that server)

Then set the following two variables in a .env file:

LOCAL_DISCORD_SERVER_ID
LOCAL_FLUID_FILE_ID

Once complete, you can run the app against a local routerlicious server by running

`npm run start:azure-local`

in one terminal, then starting the dev server with

`npm run start`

Note that this stores the backing puzzlehunt documents in your local routerlicious server.
If you need to use this workflow with the discord bot, you'll also need to add the bot to a test server and create a new puzzlehunt.
The discord bot still needs a mechanism for the deployed bot to ignore commands on local servers, however (or you can just deploy
the commands to a specific server).

## Running against deployed belle-bot

[This guide](https://learn.microsoft.com/en-us/azure/static-web-apps/add-api?tabs=vanilla-javascript) is generally helpful.

Short version of relevant steps:

-   Install the Azure Functions and Azure Static Websites extensions from VS Code
-   Run `npm i -g @azure/static-web-apps-cli`
-   Run `npm run start`
-   Open a browser to `http://localhost:9000`.

This project uses an azure function to fetch tokens for the fluid relay service.
The architecture generally follows [these lines](https://learn.microsoft.com/en-us/azure/azure-fluid-relay/how-tos/azure-function-token-provider).

For additional debugging tips such as how to debug the API, [this doc may be useful](http://learn.microsoft.com/en-us/azure/static-web-apps/local-development).

## Penpa solution diagrams

If you are testing logic puzzle diagrams, the penpa submodule must be cloned.
Before running, testing, or building the site, run `git submodule update --init`
from the repository root, or clone with `--recurse-submodules`.

## TODO

-   Improve puzzle page TreeView performance, right now rerendering behavior is quite egregious (and now that backing data format is tree-based, could actually get pretty efficient incremental inval without too much work)
-   Improve tab navigation on modal editor. May want to use dialog FAST component instead.
-   Improve overall setup running against local server + local bot instance.

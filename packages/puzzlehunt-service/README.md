# Puzzlehunt document service

The service stores hunts in PostgreSQL. Its HTTP API lets the website read and
edit a hunt and subscribe to revision changes. If you're writing a client,
start with the [document model example](../puzzlehunt-model/README.md#open-and-edit-a-hunt).

## Run locally

Use the [workspace prerequisites](../../README.md#build-from-a-clean-checkout)
and a local PostgreSQL server with `createdb` and `psql`. From the repository
root, run `pnpm install` and `pnpm build:puzzlehunt-service`. Copy
[`.example.env`](.example.env) to `.env` **at the repository root**, or merge
its settings into your existing file. Set `DATABASE_URL` to the database below.

### Set up a new database

```sh
createdb --host=127.0.0.1 --username=postgres belle_puzzles
pnpm init:puzzlehunt-service
```

Run the initializer **once per fresh database**. It installs the
[schema](../puzzlehunt-model/src/postgres/schema.sql), not a hunt. If you already
have a hunt database, point `DATABASE_URL` at it and skip initialization. For
a plain SQL backup, restore it into an empty database **instead of** running
the initializer:

```sh
psql --host=127.0.0.1 --username=postgres --dbname=belle_puzzles --single-transaction --set=ON_ERROR_STOP=1 --file=backup.sql
```

Start the API with `pnpm start:puzzlehunt-service`. With the example settings,
visit <http://127.0.0.1:3001/liveness> to check that it's listening.
Use the [bot](../bot/README.md) and `/create` to set up a hunt with Discord
channels and a Drive folder. An API-only create makes an empty document.

### Configuration

| Variable                                                                   | Purpose                                                                                                                                                    |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                             | PostgreSQL connection URL. Use a direct or session-pooled connection: revision notifications use `LISTEN`.                                                 |
| `VITE_BELLE_BOT_CLIENT_ID`                                                 | Discord OAuth application ID expected by the service. Defaults to the value in the [site configuration](../site/.env); override it for a test application. |
| `HOST`, `PORT`                                                             | Listen address and port (defaults: `0.0.0.0`, `3001`). Use `127.0.0.1` for local-only access.                                                              |
| `PUZZLEHUNT_ALLOWED_ORIGINS`                                               | Comma-separated browser origins, e.g. `http://localhost:9000`.                                                                                             |
| `PUZZLEHUNT_SERVICE_TOKEN`                                                 | Optional credential for the trusted bot. Use at least 32 non-whitespace characters; keep it server-side.                                                   |
| `PUZZLEHUNT_USER_REQUESTS_PER_MINUTE`, `PUZZLEHUNT_IP_REQUESTS_PER_MINUTE` | Per-host request limits (defaults: 120 per verified user and 6000 per IP). A 429 response includes `Retry-After`.                                          |

## API and authorization

The standalone server exposes the routes below at its root. In the
[combined deployment](../../infra/combined-host.md), prefix them with `/puzzlehunt`.
All hunt routes require an explicit `Authorization` header:

-   **Bearer:** a Discord OAuth token for the configured application, with
    `identify` and `guilds` scopes. Members can read and edit hunts in their
    guild; Discord channel permissions don't narrow this access. Requests and
    stream reconnections may reuse a cached grant rather than immediately
    observing a membership change.
-   **Service:** the shared credential for a trusted server-side caller. The
    service checks it locally; it does not verify the bot's guild membership
    with Discord. The standalone service does not need `DISCORD_TOKEN`.

Routes are relative to `/guilds/:guildId/hunts`:

| Method and path          | Result                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `GET /`                  | List the guild's hunts, including which one is active.                                                               |
| `POST /`                 | Create and select an empty hunt from `{ name, configuration? }`.                                                     |
| `GET /active`            | Read the active snapshot, or 404 if none is selected.                                                                |
| `PUT /active`            | Select an existing hunt with `{ huntId }` and return its snapshot.                                                   |
| `GET /:huntId`           | Read a hunt snapshot. With `?since=R`, read changes since revision R, or a full snapshot if history isn't available. |
| `POST /:huntId/commands` | Submit a JSON command. Add `?since=R` to receive an update with the acknowledgement.                                 |
| `GET /:huntId/changes`   | Subscribe to server-sent revision hints. Read the changes from the API; the stream isn't the document.               |

A failed response does not always mean a failed write. Retry an uncertain edit
with its **original command ID**. Creation has no idempotency key: list the
guild's hunts before attempting another create. Switching the active hunt
doesn't redirect already-open models or subscriptions.

Run `pnpm --filter @belle-puzzles/puzzlehunt-service test` for the service tests.
For a deployed hunt, use the [database inspection guide](../../infra/debug/README.md)
or [Azure log queries](../../infra/telemetry.md).

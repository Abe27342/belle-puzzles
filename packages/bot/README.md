# Belle Bot

TODO: Better telemetry story.
TODO: Show error messages in a channel for the server?

TODO: Make sense of layering in this package. Right now it's set up to use a project build with tsc because
without it build times are ~3x slower due to large number of file imports from google APIs. But there are
probably more gains to be had in the realm with more sensible layering and package structure.

TODO: consider using [forever](https://www.npmjs.com/package/forever)

## PostgreSQL hunts

`/create` uses PostgreSQL for every guild the bot handles. `GUILD_ALLOW_LIST` and
`GUILD_BLOCK_LIST` control which guilds the bot serves, not how hunts are stored.
Commands and the website metadata endpoint use the guild's active PostgreSQL
hunt. Keep the `belle-bot-admin` text channel for commands such as `/resync`;
it can be empty. The bot does not read or write setup pins. Existing pins can
be left in place, and the bot will not open a legacy file if no hunt is active.

Older hunts can omit the Discord log channels. In that case the bot sends no
puzzle-add, solve, or status announcements. If logging is configured, all three
channel IDs are required.

```dotenv
DATABASE_URL=postgresql://local_user:local_password@127.0.0.1:5432/local_hunts
PUZZLEHUNT_SERVICE_BASE_URL=http://127.0.0.1:3001
PUZZLEHUNT_SERVICE_TOKEN=<at-least-32-non-whitespace-characters>
CLIENT_ID=<local-discord-application-id>
VITE_BELLE_BOT_CLIENT_ID=<same-local-discord-application-id>
DISCORD_TOKEN=<local-test-bot-token>
```

With PostgreSQL running and the [database initialized](../puzzlehunt-service/README.md#set-up-a-new-database),
select **Launch Discord Bot + Puzzlehunt Service (PostgreSQL)** in VS Code and press F5.

## Tests

`pnpm --filter @belle-puzzles/bot test` needs no configured database.
Command and sync tests use PGlite (in-process PostgreSQL) with the real
hunt schema and mock Discord and Google services. The HTTP, SSE, and `LISTEN`
integration tests still start their own disposable native PostgreSQL server.

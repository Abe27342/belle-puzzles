# Belle Bot

TODO: Better telemetry story.
TODO: Show error messages in a channel for the server?

TODO: Make sense of layering in this package. Right now it's set up to use a project build with tsc because
without it build times are ~3x slower due to large number of file imports from google APIs. But there are
probably more gains to be had in the realm with more sensible layering and package structure.

TODO: consider using [forever](https://www.npmjs.com/package/forever)

## PostgreSQL hunts

`/create` uses PostgreSQL for every guild the bot handles. `GUILD_ALLOW_LIST` and
`GUILD_BLOCK_LIST` control which guilds the bot serves.
Commands and the website metadata endpoint use the guild's active PostgreSQL
hunt. Creating a hunt will create several starter channels, including those for logging and an admin channel. Some commands, like `/resync`, can only be run from the admin channel.

Use `/create` for the first hunt. After that, run `/hunts` in the server's
`#belle-bot-admin` text channel. Access to that channel is sufficient; Discord
Administrator permission is not required.

| Command | Effect |
| --- | --- |
| `/hunts list [page]` | Lists this server's hunts, marks the active one, and shows IDs to copy into the other commands. |
| `/hunts create name folder_link` | Creates and activates a hunt. It reuses the admin channel but gets its own index category, logs, and All Puzzles role. |
| `/hunts set_active hunt_id` | Selects the hunt used by normal bot commands and the website. Does not move Discord channels. |
| `/hunts delete hunt_id` | Previews deletion. Add `confirm:True` to permanently delete the inactive hunt and its PostgreSQL history. The active hunt cannot be deleted. Discord channels, roles, and Google Drive files are left in place. |

Older hunts can omit the Discord log channels. In that case the bot sends no
puzzle-add, solve, or status announcements. If logging is configured, all three
channel IDs are required.

Sample required .env:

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

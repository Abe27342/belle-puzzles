# Belle Bot

TODO: Better telemetry story.
TODO: Show error messages in a channel for the server?

TODO: Make sense of layering in this package. Right now it's set up to use a project build with tsc because
without it build times are ~3x slower due to large number of file imports from google APIs. But there are
probably more gains to be had in the realm with more sensible layering and package structure.

TODO: consider using [forever](https://www.npmjs.com/package/forever)

## PostgreSQL bot opt-in

Set these variables in the bot environment. `POSTGRES_HUNT_GUILD_IDS` accepts a comma-separated list.

```dotenv
POSTGRES_HUNT_GUILD_IDS=123456789012345678
DATABASE_URL=postgresql://local_user:local_password@127.0.0.1:5432/local_hunts
PUZZLEHUNT_SERVICE_BASE_URL=http://127.0.0.1:3001
PUZZLEHUNT_SERVICE_TOKEN=<at-least-32-non-whitespace-characters>
CLIENT_ID=<local-discord-application-id>
VITE_BELLE_BOT_CLIENT_ID=<same-local-discord-application-id>
DISCORD_TOKEN=<local-test-bot-token>
```

With PostgreSQL running and the [database initialized](../puzzlehunt-service/README.md#set-up-a-new-database),
select **Launch Discord Bot + Puzzlehunt Service (PostgreSQL)** in VS Code and press F5.

When a command adds several puzzles, the PostgreSQL worker provisions up to three
Google Sheets at a time alongside serial, parent-first Discord provisioning. It
waits for those jobs before delivering the hunt's ordered log messages.

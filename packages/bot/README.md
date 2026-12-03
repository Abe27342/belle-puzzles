# Belle Bot

TODO: Better telemetry story.
TODO: Show error messages in a channel for the server?

TODO: Make sense of layering in this package. Right now it's set up to use a project build with tsc because
without it build times are ~3x slower due to large number of file imports from google APIs. But there are
probably more gains to be had in the realm with more sensible layering and package structure.

TODO: consider using [forever](https://www.npmjs.com/package/forever)

## PostgreSQL bot opt-in

Fluid remains the default. `DATABASE_URL` alone does not select PostgreSQL. Opt in
only a local test bot/guild with these **server-only** environment settings
(the root `.env` is ignored):

```dotenv
POSTGRES_HUNT_GUILD_IDS=123456789012345678
DATABASE_URL=postgresql://local_user:local_password@127.0.0.1:5432/local_hunts
PUZZLEHUNT_SERVICE_BASE_URL=http://127.0.0.1:3001
PUZZLEHUNT_SERVICE_TOKEN=<at-least-32-non-whitespace-characters>
CLIENT_ID=<local-discord-application-id>
VITE_BELLE_BOT_CLIENT_ID=<same-local-discord-application-id>
DISCORD_TOKEN=<local-test-bot-token>
```

`POSTGRES_HUNT_GUILD_IDS` has no default; when present it must be a nonempty
comma-separated list of Discord IDs. Only opted-in guilds normally handled by
this bot instance use the backend. No separate allowlist is required; a nonempty
`GUILD_ALLOW_LIST` takes precedence, otherwise `GUILD_BLOCK_LIST` applies.
Other handled guilds remain Fluid. The service URL and database URL are required, must use `localhost`,
`127.0.0.1`, or `[::1]`, and cannot have query overrides or fragments. The service
URL cannot contain credentials. Never expose `PUZZLEHUNT_SERVICE_TOKEN` or
`DATABASE_URL` to the browser. The service and browser use
`VITE_BELLE_BOT_CLIENT_ID`, which must identify the same application as bot
`CLIENT_ID`.

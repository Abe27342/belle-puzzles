# Belle Discord bot

The bot gives a hunt team Discord commands for organizing rounds and puzzles.
It also creates puzzle channels and Google Sheets and keeps the Discord index
in sync with the hunt.

## Run on a test server

1. Follow the [workspace setup](../../README.md#build-from-a-clean-checkout)
   and [initialize a local hunt database](../puzzlehunt-service/README.md#set-up-a-new-database).
2. Invite your test Discord application to a server where it won't compete with
   another Belle instance. In the repository root's `.env`, keep the service's
   `DATABASE_URL` and add the settings below. `CLIENT_ID` and `VITE_BELLE_BOT_CLIENT_ID`
   must identify the same Discord application.

    ```dotenv
    CLIENT_ID=<test-application-id>
    VITE_BELLE_BOT_CLIENT_ID=<test-application-id>
    DISCORD_TOKEN=<test-bot-token>
    GUILD_ALLOW_LIST=<test-server-id>
    GUILD_ID=<test-server-id>
    PUZZLEHUNT_SERVICE_BASE_URL=http://127.0.0.1:3001
    PUZZLEHUNT_SERVICE_TOKEN=<shared-secret-of-at-least-32-non-whitespace-characters>
    ```

3. Register the slash commands in `GUILD_ID` with
   `pnpm --filter @belle-puzzles/bot update-commands` from the repository root.
   This uses the built bot; rebuild after changing commands. CI handles registration
   for the project's test server and production.
4. Start **Launch Discord Bot + Puzzlehunt Service (PostgreSQL)** in VS Code,
   or run `pnpm start:puzzlehunt-service` and `pnpm start:bot` in separate
   terminals. With the default ports the bot listens on 3000 and the service on 3001.

**To provision sheets**, also set `GOOGLE_API_KEY` in the root `.env` to the
Google service account's JSON credentials (not an API key string). Give that
account editor access to the hunt's Drive folder and access to the
[sheet template](src/integrations/google.ts). In Discord, use `/create` to
start a hunt; the [organizer guide](https://belle-puzzles.com/about/setup)
walks through creating the first round and puzzle.

## Troubleshooting and tests

-   If Discord no longer reflects the saved hunt, run `/resync` in the hunt's admin channel.
-   If a write is reported as uncertain, check the saved hunt before repeating
    it: a missing acknowledgement does not mean the write failed. See the
    [database inspection guide](../../infra/debug/README.md) or the
    [combined-host log queries](../../infra/telemetry.md) to trace it.
-   Run `pnpm --filter @belle-puzzles/bot test`. The tests use disposable
    databases and mock Discord and Google; they don't need a configured hunt.

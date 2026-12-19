# Belle Bot

TODO: Show error messages in a channel for the server?

TODO: Make sense of layering in this package. Right now it's set up to use a project build with tsc because
without it build times are ~3x slower due to large number of file imports from google APIs. But there are
probably more gains to be had in the realm with more sensible layering and package structure.

TODO: consider using [forever](https://www.npmjs.com/package/forever)

## Reading bot logs

`discord.work_failed` identifies whether a command, channel update, or startup
task failed. Other records can describe the same error at another layer:
`hunt.write_uncertain` means to check the committed hunt before repeating the
mutation; `bot.shutdown_failed` means shutdown could not complete.

`google.sheets.unexpected_status` includes the operation and HTTP status, not
the SDK response or sheet contents. Rejected SDK calls propagate normally.
`BELLE_LOG_LEVEL=debug` includes the reason a malformed Discord control was
rejected. Guild routing decisions remain visible at `info`.

## PostgreSQL hunts

`/create` uses PostgreSQL for every guild the bot handles. `GUILD_ALLOW_LIST` and
`GUILD_BLOCK_LIST` control which guilds the bot serves.
At `info`, `discord.interaction_routed` and `discord.channel_update_routed`
record the guild routing decision (`process` or `ignore`), not whether the work
succeeded. Both include `guildId`; processed channel updates also include `channelId`.
Commands and the website metadata endpoint use the guild's active PostgreSQL
hunt. Creating a hunt will create several starter channels, including those for logging and an admin channel. Some commands, like `/resync`, can only be run from the admin channel.

The website's server picker caches Discord token digests mapped to user IDs and
user IDs mapped to guild IDs. Both caches hold at most 1,000 entries and expire
one hour after lookup, even if read repeatedly. The picker always uses the bot's
current guilds, names, and allow list. A user's membership changes can take up to
one hour to appear in the picker; hunt access is authorized separately.

The server picker and hunt metadata routes use the same [IP and per-user request
limits](../puzzlehunt-service/README.md#configuration) as the document API.

`PuzzlehuntProvider` shares a live model between Discord commands and authorized
website metadata polls. The first access opens the model
and subscribes to the service's SSE revision stream; a warm command does not check
the revision or reread the document before submitting. The hunt page's five-minute
polls renew the model's 15-minute idle expiry. Idle expiry, LRU eviction (16 hunts),
and shutdown close the subscription. The limit applies to cached models, not reads
in progress. If all 16 models have unacknowledged writes, a new hunt cannot enter
the cache until a write settles. Active-hunt switches invalidate the guild's
selection without redirecting outstanding work for the previous hunt.

The durable worker opens the same model by guild and hunt ID when a provisioning
job needs it, even for an inactive hunt. PostgreSQL still tracks retries and
confirmed resource IDs. Idle scans and historical log or deletion events do not
open a model. Committed changes to a live model update affected Discord channels,
embeds, and permissions best-effort; use `/resync` to repair display changes
missed while a hunt was cold.

At `info`, `discord.sync_summary` reports confirmed Discord writes for a rendered
hunt revision: cards posted, pinned, or edited; channel renames and moves; and
channel permission sets replaced. A move and a rename on one channel count as
two writes. `huntId`, `fromRevision`, and `revision` identify the change: if
several revisions arrive before rendering, one record covers the range. Reads,
unchanged cards, and failed writes do not count. A render with no confirmed
writes stays silent. Manual `/resync`, provisioning, and announcements are
separate from revision rendering.

`worker.retry_scheduled` is a warning: `work`, `attempt` (starting at 1), and
`delayMs` describe a retry recorded in PostgreSQL. `worker.event_skipped`
means a Discord announcement reached its retry limit; later announcements
can now proceed. `worker.work_inactive` means the failed work is no longer
pending. If PostgreSQL cannot record the outcome, `worker.outcome_record_failed`
describes the integration failure and the pass reports the database error
separately. Neither record claims that a retry was scheduled.
The optional `onError` callback observes worker, pool, and change-feed failures
after structured reporting. Use it for alerts or other reactions; it need not
log the same failure again.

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

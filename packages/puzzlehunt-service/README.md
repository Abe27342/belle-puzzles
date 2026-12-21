# Puzzlehunt application service

The puzzlehunt application service is an HTTP API for puzzlehunt documents stored
in PostgreSQL. It provides guild-scoped reads, transactional editing commands,
and server-sent events (SSE) that notify clients when a hunt's revision changes.
Discord supplies user identity and guild membership for authorization.

## Running

Use Node 20.15 or newer, pnpm, and a running PostgreSQL server. The database setup
commands below use PostgreSQL's `createdb` and `psql` tools.

From the repository root, install dependencies, build the service, and create
your local configuration. If `.env` already exists, merge the example's settings
into it instead of running `Copy-Item`:

```powershell
pnpm install
pnpm build:puzzlehunt-service
Copy-Item packages\puzzlehunt-service\.example.env .env
```

Edit `.env` to set `DATABASE_URL` to your database's connection URL.
The service and initializer both load this file; environment variables supplied
by the host take precedence. Shared website defaults are then loaded from
`packages/site/.env`, reusing its `VITE_BELLE_BOT_CLIENT_ID` rather than duplicating
the Discord application ID.

### Set up a new database

Create an empty database, then initialize its schema:

```powershell
createdb --host=127.0.0.1 --username=postgres belle_puzzles
pnpm init:puzzlehunt-service
```

The initializer uses `DATABASE_URL` from `.env`. It applies
`packages/puzzlehunt-model/src/postgres/schema.sql` in one transaction. It takes
no arguments and creates no hunts or active selections. Run it once per fresh
database; rerunning it on an initialized database fails without changing its data.
After starting the service, create the first hunt for a guild with an authorized
`POST /guilds/:guildId/hunts`. That request also selects the hunt as active.

### Use an existing database

Set `DATABASE_URL` in `.env` to an existing puzzlehunt database, retaining its
hunts and active-hunt selections. To load a plain SQL backup into a fresh database:

```powershell
createdb --host=127.0.0.1 --username=postgres belle_puzzles
psql --host=127.0.0.1 --username=postgres --dbname=belle_puzzles --single-transaction --set=ON_ERROR_STOP=1 --file=backup.sql
```

Point `.env` at the restored database. Schema and data come from the backup, so
skip the initializer.

### Start the service

For either database setup:

```powershell
pnpm start:puzzlehunt-service
```

The example configuration listens on `http://127.0.0.1:3001`. An authenticated
`GET /guilds/:guildId/hunts/active` retrieves the selected hunt and its ID.

### Configuration

| Environment variable                  | Purpose                                                                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                        | Required PostgreSQL connection URL. Configure verified TLS for remote databases through the connection settings.                                   |
| `VITE_BELLE_BOT_CLIENT_ID`            | Expected Discord OAuth application ID, shared with the website's `packages/site/.env`. Host/root `.env` settings can override the shared default.  |
| `HOST`                                | Listen address; defaults to `0.0.0.0` for container hosting. Use `127.0.0.1` for local-only access.                                                |
| `PORT`                                | Listen port; defaults to `3001`. `0` allows a host-assigned local port.                                                                            |
| `PUZZLEHUNT_ALLOWED_ORIGINS`          | Comma-separated browser origins. Browser requests must match an allowed origin; authentication uses explicit headers.                              |
| `PUZZLEHUNT_USER_REQUESTS_PER_MINUTE` | Requests per verified Discord user per host; defaults to `120`. Override with a positive decimal safe integer.                                     |
| `PUZZLEHUNT_IP_REQUESTS_PER_MINUTE`   | Requests per source IP per host; defaults to `6000`. Override with a positive decimal safe integer.                                                |
| `PUZZLEHUNT_SERVICE_TOKEN`            | Optional separate trusted-bot credential, at least 32 non-whitespace characters. Keep this server-side; never include it in website configuration. |
| `DISCORD_TOKEN`                       | Discord bot token, required only when trusted-service access is enabled. Used to verify the bot belongs to the requested guild.                    |

Keep local secrets in the root `.env` (ignored by Git); use the hosting environment
for deployed secrets. Terminate public HTTPS at the container ingress/reverse
proxy. The service uses a five-connection PostgreSQL pool plus one dedicated,
session-affine LISTEN connection for revision hints. Use a direct or session-pooled
connection URL. It checks database/schema availability before listening, and
closes change streams before draining HTTP requests and closing the database
connections on shutdown.
`GET /liveness` checks that the HTTP process is responding.

Bot metadata (including `mutualGuilds`) and document routes use `express-rate-limit`
with two 60-second windows: source IP before Discord calls, then verified Discord
user ID across guilds and tokens. The combined host shares both counters across
the APIs; separate processes have separate in-memory counters. Opening an SSE
stream counts once. Heartbeats, liveness, and authenticated trusted-service calls
do not count. Either limit returns HTTP 429 with `Retry-After` in seconds.

The IP key uses the peer address (IPv4 or the library's default IPv6 /56);
the hosts do not trust forwarded IP headers. Users behind one NAT or ingress
proxy can share the IP quota; their per-user quotas remain independent.

### Server logs

The puzzlehunt service emits one bounded JSON line per event, whether it runs
standalone or in the combined host. `event` and `component` identify what
happened; `level` is the application severity (not the App Service container's
severity). Failures can include a safe error code and source frames, not raw
provider responses, credentials, command contents, or exception messages.

At the default `BELLE_LOG_LEVEL=info`, OpenTelemetry reports activity in
five-minute windows and flushes the last partial window at shutdown:

-   `hunt.requests.summary`, `hunt.phases.summary`, and `db.pool.acquire.summary`
    give the count, mean and maximum duration in milliseconds per active series.
-   `hunt.streams.summary` reports opens, ends by reason, and the current active
    count. An idle window (including one with only unchanged open streams) emits
    nothing.

Snapshot reads, delta reads and command submissions get individual completion
records only for an abort, a 5xx, an unexpected 4xx or a duration of at least
500 ms. These include the trace ID even when no span was sampled. Temporarily
set `BELLE_LOG_LEVEL=debug` to log `hunt.span` for a 5% sample of requests and
their child spans. Use `warn` or `error` to omit summaries.

`http.request.failed` reports the HTTP error itself, independently of the
`hunt.request.failed` completion record. Its `reason` distinguishes an unexpected
exception, a failure after headers were sent, and an unavailable change feed.
An app embedding the service can supply `onError` to observe the original
exception after it is logged, without changing the response. Leave it unset
if the caller has nothing to add. Expected rejections and the known
feed-unavailable 503 do not notify this observer.

See [src/telemetry.ts](./src/telemetry.ts) for the request, phase, database
pool and SSE measurements.

### Telemetry queries (Azure Log Analytics)

Run each KQL block independently in **Logs** for the combined Web App. If
querying a shared workspace instead, scope the query to the Web App's resource
ID with `| where _ResourceId =~ "<Web App resource ID>"` after the table name.
The [logging setup](../../infra/combined-host.md#enable-console-logging-on-an-existing-host)
sends console output to `AppServiceConsoleLogs`; the application event is JSON
in `ResultDescription`.

#### Traffic and error charts

Run these in the **Chart** view to compare the last 24 hours in 15-minute
buckets. The request summaries arrive about every five minutes and are plotted
when logged, so the latest bucket can be incomplete. An empty bucket means no
matching telemetry was logged, not necessarily that the host was idle.

**What traffic is the combined host handling?** Each hunt summary contributes
its request count; each routed Discord interaction contributes one. The series
measure different operations, not website visits or unique users. SSE
connections aren't included.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) in ("hunt.requests.summary", "discord.interaction_routed")
| extend isHunt = tostring(e.event) == "hunt.requests.summary"
| extend activity = iff(isHunt, tostring(e.operation), "Discord interaction"),
         n = iff(isHunt, tolong(e["count"]), tolong(1))
| summarize operations=sum(n) by bin(TimeGenerated, 15m), activity
| order by TimeGenerated asc
| render columnchart with (kind=stacked, title="Hunt requests and Discord interactions")
```

**Are hunt requests failing?** This chart uses only the request summaries, so
an exception and its completion log won't count twice. Keep 4xx responses
(which include expected rejections) and aborted connections separate from 5xx
server errors.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) == "hunt.requests.summary"
| extend n = tolong(e["count"]), code = toint(e.status)
| summarize http4xx=sumif(n, code between (400 .. 499)),
            http5xx=sumif(n, code between (500 .. 599)),
            aborted=sumif(n, tostring(e.status) == "aborted") by bin(TimeGenerated, 15m)
| order by TimeGenerated asc
| render columnchart with (kind=stacked, title="Hunt request outcomes: 4xx, 5xx and aborted")
```

**Which component is logging errors?** Each bar counts `error` records,
including worker or integration failures that don't produce an HTTP 5xx.
Use the recent-failures table below to inspect the events behind a spike.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.level) == "error"
| summarize records=count() by bin(TimeGenerated, 15m), component=tostring(e.component)
| order by TimeGenerated asc
| render columnchart with (kind=stacked, title="Error logs by component")
```

#### Drill-down queries

**What failed recently?** Start here for both the API and bot. The status,
reason, and sanitized error help distinguish an HTTP failure from a worker
failure. These are log records, not an incident count: different layers can
report different consequences of the same error.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(1h)
| extend e = parse_json(ResultDescription)
| where tostring(e.level) in ("warn", "error")
| project TimeGenerated, component=tostring(e.component), event=tostring(e.event),
          operation=tostring(e.operation), status=tostring(e.status), reason=tostring(e.reason),
          traceId=tostring(e.traceId), error=e.error
| top 100 by TimeGenerated desc
```

**Is traffic, latency, or the number of failed requests rising?** Use request
summaries for snapshot reads, delta reads, and command submissions. Each summary
represents multiple observations, so sum its `count` rather than counting log
rows. Weight the mean by that count; it is approximate because each window's
mean is rounded. Percentiles cannot be recovered from these summaries.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) == "hunt.requests.summary"
| extend n = tolong(e["count"]), status = tostring(e.status)
| summarize requests=sum(n), serverErrors=sumif(n, toint(status) >= 500),
            aborted=sumif(n, status == "aborted"), totalMs=sum(n * todouble(e.meanMs)),
            maxMs=max(tolong(e.maxMs)) by bin(TimeGenerated, 30m), operation=tostring(e.operation)
| project TimeGenerated, operation, requests, serverErrors, aborted,
          approxMeanMs=round(totalMs / requests, 1), maxMs
| order by TimeGenerated desc
```

**Where is the API spending time?** This shows the slowest observed phases by
export window. Compare `command.commit` with `command.readback` and
`db.pool.acquire`. Pool acquisition measures waiting for or opening a connection,
not executing SQL; it can occur inside another phase, so don't add the times.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(6h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) in ("hunt.phases.summary", "db.pool.acquire.summary")
| project TimeGenerated, operation=tostring(e.operation),
          phase=iff(tostring(e.event) == "db.pool.acquire.summary", "db.pool.acquire", tostring(e.phase)),
          outcome=tostring(e.outcome), samples=tolong(e["count"]), meanMs=todouble(e.meanMs), maxMs=tolong(e.maxMs)
| top 30 by maxMs desc
```

**What happened during one slow or failed request?** Copy a nonempty `traceId`
from a request completion in **What failed recently?** At `info` you can see the
completion; child spans appear only if debug logging was enabled and that
request was sampled. Enabling debug later won't backfill them.

```kusto
let targetTrace = "<paste traceId here>";
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.traceId) == targetTrace
| project TimeGenerated, event=tostring(e.event), operation=tostring(e.operation),
          span=tostring(e.name), spanId=tostring(e.spanId), parentSpanId=tostring(e.parentSpanId),
          durationMs=tolong(e.durationMs), status=tostring(e.status)
| order by TimeGenerated asc
```

**Why are live-update streams closing?** Compare client disconnects and
scheduled rotations with backpressure, feed closures, and errors. `active`
is a snapshot for the emitting process, not a count to sum over time. An idle
window produces no row, even if streams remain connected.

Use the table for all close reasons, or switch to the graph to compare active
connections with the number of streams that ended for each highlighted reason.
Uncomment only one of the two endings.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(6h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) == "hunt.streams.summary"
| project TimeGenerated, active=tolong(e.active), opened=tolong(e.opened),
          clientClose=tolong(e.client_close), rotation=tolong(e.rotation),
          backpressure=tolong(e.backpressure), feedClosed=tolong(e.feed_closed), errors=tolong(e.errors)
// for table
| order by TimeGenerated desc
// for graph
// | project TimeGenerated, active, errors, backpressure, feedClosed
// | order by TimeGenerated asc
// | render columnchart with (kind=unstacked, title="Active streams and reasons streams ended")
```

**What did a hunt revision change in Discord?** The combined host also emits
the bot's sync summaries. Each row counts confirmed writes for one render; a
row can cover several queued revisions. No row is expected for a no-op render.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(6h)
| extend e = parse_json(ResultDescription)
| where tostring(e.event) == "discord.sync_summary"
| project TimeGenerated, huntId=tostring(e.huntId), fromRevision=tolong(e.fromRevision), revision=tolong(e.revision),
          cardsPosted=tolong(e.cardsPosted), cardsPinned=tolong(e.cardsPinned), cardsEdited=tolong(e.cardsEdited),
          channelsRenamed=tolong(e.channelsRenamed), channelsMoved=tolong(e.channelsMoved),
          permissionSetsUpdated=tolong(e.permissionSetsUpdated)
| order by TimeGenerated desc
```

## Hosting with the Discord bot

Build the bot and service into one image from the repository root:

```sh
docker build --target combined -t belle-combined .
```

The combined host listens on `PORT` (default `3000`). Use the host origin for
the bot metadata API and `/puzzlehunt` on that origin for the document API and
SSE. Use `/liveness` to check that both the service and bot have started.

Run one bot instance per guild. New hunts created with `/create` use PostgreSQL. For a remote database, `DATABASE_URL` must specify
`?sslmode=verify-full` with no other query parameters.

## API and authorization

Document requests use one of two explicit authorization schemes:

-   `Authorization: Bearer <token>` carries a person's Discord OAuth access token,
    which must be issued for Belle's configured application with the `identify` and `guilds` scopes.
    Guild members may read, create, select, and edit that guild's hunts.
-   `Authorization: Service <token>` carries the optional trusted-bot credential,
    separate from the Discord bot token.
    It grants read/write access only to guilds the configured bot can access.
    Keep this credential exclusively in trusted server-side callers.

On a bearer grant cache miss, the service calls Discord's `GET /api/v10/oauth2/@me`
to verify `application.id` against `VITE_BELLE_BOT_CLIENT_ID` and obtain `user.id`.
It then checks membership via `GET /api/v10/users/@me/guilds`, following pagination
as needed. The grant caches that user ID for this token and guild no later than
the token's expiry. Cache hits need no Discord call for authorization or quota.
Individual Discord channel permissions and roles do not narrow hunt access.

Authentication precedes document reads, JSON parsing, and commands. The store
independently requires the requested hunt to belong to the authorized guild.
Requests carry credentials in an explicit `Authorization` header over HTTPS;
browser clients omit cookies. CORS limits browser origins in addition to, rather
than instead of, these authorization checks.
Treat bearer tokens as secrets: possession grants the holder the user's access
until the token expires or is revoked.

| Route                                                  | Result                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `GET /guilds/:guildId/hunts`                           | `{ guildId, hunts: [{ huntId, name, active }] }`, including inactive hunts.          |
| `POST /guilds/:guildId/hunts`                          | `{ name, configuration? }` in; 201 with a new empty `HuntSnapshot`, selected active. |
| `GET /guilds/:guildId/hunts/active`                    | Current `HuntSnapshot` selected by `active_hunts`, or 404 if none is selected.       |
| `PUT /guilds/:guildId/hunts/active`                    | `{ huntId }` in; 200 with the selected `HuntSnapshot`, or 404 outside this guild.    |
| `GET /guilds/:guildId/hunts/:huntId`                   | Scoped `HuntSnapshot`.                                                               |
| `POST /guilds/:guildId/hunts/:huntId/commands`         | `HuntCommandRequest` in, committed `HuntCommandResult` out.                          |
| `GET /guilds/:guildId/hunts/:huntId?since=R`           | Revision-relative `HuntStateUpdate`, with explicit full fallback.                    |
| `POST /guilds/:guildId/hunts/:huntId/commands?since=R` | `{ receipt, replayed, update: HuntStateUpdate }`; unchanged command body.            |
| `GET /guilds/:guildId/hunts/:huntId/changes`           | Authorized SSE revision hints, including a current baseline on every connection.     |

For `POST .../commands?since=R`, `hunt.command.committed_response_failed`
means the command store returned a receipt but the API could not return the
synchronization response. The HTTP 500 is not a rejection of the write.
Check the committed hunt state rather than submitting a new mutation.

After authorization, concurrent HTTP delta reads with the same
guild ID, hunt ID, and decoded `since` revision share one in-flight read. Each
host's LRU tracks up to 256 such keys and retains no completed results. Snapshot
reads and command readbacks stay independent.

Commands require `application/json`, have a 1 MiB request limit, and reject
unknown properties and integration-only commands. Responses are uncached.
Creation and active-selection requests use the same content type, size limit,
and guild authorization, without an additional administrator/role requirement.
Creation accepts a nonblank name and optional common hunt configuration. It
persists independent, revision-zero data and selects the new hunt in one atomic
database statement. Selection changes only the guild's active pointer; it does
not reset or delete previous hunts, their contents, or their integration work.
List results include every hunt in the authorized guild, ordered by creation time
then ID, with at most one marked active. A guild with no hunts returns an empty
list. Open models and SSE streams retain their original hunt identity.

`update-configuration` accepts the common hunt configuration, including logging
channel mappings; omitted fields are unchanged. Root-round creation and root
moves omit `parentId` rather than sending `null`. Store-backed integration workers
use a separate completion capability.

Full snapshots keep `huntId`, `guildId`, `schemaVersion`, and `revision` outside
`document`; `document` contains `name`, `configuration`, and `nodes`. Incremental
updates retain flat `name`/`configuration` fields and assemble that same document
shape. For incremental command acknowledgements the route explicitly submits
once, then reads current state; a failed post-commit read is uncertainty, not a
rejected mutation.

Failures use `{ "error": { "code": "...", "message": "..." } }`.
Explicit 400/404/409 domain rejections and 401/403 authorization failures mean
the request did not commit. Wrong methods (405), oversized bodies (413), and
unsupported content (415) are also explicit rejections. Unexpected failures are
logged server-side and return a generic 500, without database or credential details.
A failed response does not imply a failed commit: retry uncertain document commands
with their original command ID, never a new one. Creation is not idempotent and
has no command ID. After an uncertain creation response, list the guild's hunts
and inspect the active hunt before retrying manually; another create can produce
another empty hunt. The HTTP client never automatically retries lifecycle writes.

## HTTP-backed model

The browser-safe HTTP adapter supplies the existing optimistic model's transport:

```ts
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';

const client = new HttpHuntDocumentClient({
	baseUrl: 'http://localhost:3001',
	getToken: () => discordAccessToken,
});
const snapshot = await client.readActive(guildId);
const model = new PuzzlehuntModel(client, snapshot);
const observations = client.syncModel(model, {
	onError: (error) => console.error('Hunt observations failed.', error),
});

model.addRound('Round', 'https://example.test/round');
await model.flush();
// On page/model disposal:
observations.close();
```

Alternatively use `PuzzlehuntModel.load(client, { guildId, huntId })` when the
identity is already known. The same client exposes the collection-level API:

```ts
const created = await client.create(guildId, { name: 'Next hunt' });
const nextModel = new PuzzlehuntModel(client, created);
const { hunts } = await client.list(guildId);
const previous = hunts.find((hunt) => hunt.huntId !== created.huntId);
if (previous) {
	await client.selectActive({ guildId, huntId: previous.huntId });
}
// nextModel still refers to the newly created hunt, even after selection changes.
```

`getToken` may be asynchronous and is called for every
request, so the caller can supply a current OAuth token or server-side service
credential. Bot clients set `authScheme: 'Service'`; the default is `Bearer`.
Keeping these schemes distinct prevents invalid service keys from being forwarded
to Discord as OAuth tokens. Requests time out after 30 seconds by default
(`timeoutMs` overrides this), omit cookies, do not follow redirects, and do not
retry automatically.
`credentials: 'omit'` excludes ambient browser credentials, not the explicitly
supplied Authorization header.

The adapter validates snapshots and receipts before accepting them. Only a
recognized rejection envelope with a matching HTTP status becomes
`HuntCommandError`, allowing rollback. Network failures, timeouts, malformed
responses, and 5xx responses remain uncertain; the model keeps the original
command ID and exposes `retryPending()`.

`syncModel` keeps the supplied model synchronized by consuming authenticated SSE
revision hints and coalescing catch-up through its refresh queue. Observations never
acknowledge or automatically retry uncertain commands. Subscriptions remain bound
to the opened hunt when creation or active selection changes the guild's active hunt.

Revision-relative reads and command acknowledgements transfer complete
affected-node records and deletions. The store retains 1000 revisions of
synchronization tracking per hunt; expired/missing history explicitly returns a
full snapshot.

The `/changes` endpoint sends an initial revision followed by revision hints.
Clients should use those hints to request updates, with the durable PostgreSQL
state as the recovery source. Streams send 15-second heartbeats and rotate after 180
seconds; reconnecting requests recheck authorization. Membership revocation is
therefore checked on the next request or stream reconnection. Listener failure or
transport backpressure closes affected streams so clients can reconnect.

If the listener is unavailable before the SSE response headers are sent, including
during the baseline read, the service returns 503 with `Retry-After: 30`. Clients
should respect `Retry-After` when present. Once a stream has started, the service
cannot add response headers; rotation, listener failure, and backpressure close
the stream without a new `Retry-After` header.

Clients should reconnect with fresh credentials after EOF, network errors, 429,
or 5xx responses, using bounded backoff and jitter. A 401 means clients should
pause until credentials are renewed; 403/404 and malformed known events should
stop the subscription. Clients should use a stream inactivity watchdog separate
from the REST request-lifetime timeout, allowing for the 15-second heartbeat
interval. Clients should refresh after regaining visibility, focus, or network
connectivity and periodically to recover missed hints, and close subscriptions
when disposing the page or model. Closing a subscription does not flush pending
model changes.

## Testability

Run the focused service tests with:

```powershell
pnpm --filter @belle-puzzles/puzzlehunt-service test
```

The suites cover initialization, configuration, authorization, synchronization
routes, and the LISTEN connection lifecycle. `initializePuzzlehuntDatabase` takes
a database pool and applies only the schema, so local test fixtures can use
the same initialization as the command-line tool. Both the
initializer and its CLI entry point live in the package's `scripts/` directory.

`createPuzzlehuntApp` is the app used by the executable. Constructing it has no
environment or network side effects. Tests can supply a disposable store, a local
test authorizer, and an injectable change feed, then bind it to loopback on port
`0`. The test host owns database setup and shutdown. Production startup installs
the Discord authorizer.

## Code organization

`src/app.ts` composes request policy, CORS, the hunt router, and error handling.
`src/routes/hunts.ts` declares the routes and their named read handlers;
`src/routes/commands.ts` handles command submission, and
`src/routes/changes.ts` manages SSE subscriptions. Shared async handling, method
rejections, and error responses live in `src/middleware.ts`. The PostgreSQL LISTEN
connection lifecycle is implemented separately in `src/changes.ts`.

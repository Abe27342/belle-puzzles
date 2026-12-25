# Inspect combined-host logs in Azure

Open **Logs** for the combined Web App and run one KQL block at a time. The
[logging setup](combined-host.md#enable-console-logging-on-an-existing-host)
sends JSON events from both the Discord bot and document service to
`AppServiceConsoleLogs`. In a shared workspace, add
`| where _ResourceId =~ "<Web App resource ID>"` after the table name.

## Traffic and error charts

Use the chart view to compare the last 24 hours. Request summaries arrive about
every five minutes; the latest bucket may be incomplete. An empty bucket means
no matching telemetry was logged, not necessarily that the host was idle.

**What traffic is the combined host handling?** A hunt summary contributes its
request count; a routed Discord interaction contributes one. These aren't
website visits or unique users. SSE connections aren't included.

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

**Are hunt requests failing?** Count the request summaries, not individual
exception logs. The 4xx series includes expected rejections.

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

**Which component is logging errors?** This includes worker and integration
errors that don't produce an HTTP 5xx. Use the first drill-down to inspect a spike.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(24h)
| extend e = parse_json(ResultDescription)
| where tostring(e.level) == "error"
| summarize records=count() by bin(TimeGenerated, 15m), component=tostring(e.component)
| order by TimeGenerated asc
| render columnchart with (kind=stacked, title="Error logs by component")
```

## Drill-down queries

**What failed recently?** These are records, not an incident count: different
layers can report consequences of the same error.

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

**Is traffic, latency, or the number of failed requests rising?** Sum the
sample counts, not the log rows. The weighted mean is approximate because each
window's mean is rounded. Percentiles can't be recovered from these summaries.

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

**Where is the API spending time?** Pool acquisition measures waiting for or
opening a connection, not executing SQL. It can occur inside another phase;
don't add the times.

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
from a request completion in the recent failures. At `info` you can see the
completion; child spans appear only if `BELLE_LOG_LEVEL=debug` was enabled and
the request was sampled. Enabling debug later won't backfill them.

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

**Why are live-update streams closing?** Compare disconnects and scheduled
rotations with backpressure, feed closures, and errors. `active` is a snapshot
of one process, not a count to sum over time. Uncomment only one query ending.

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

**What did a hunt revision change in Discord?** Each row counts confirmed
writes for one render, which can cover multiple revisions. A no-op render emits
no row. To inspect saved state or pending work, use the [database guide](debug/README.md).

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

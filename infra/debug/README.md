# Inspect a puzzlehunt database with psql

Use these read-only queries to trace a Discord command from the active hunt to its puzzles and then to the worker queue. They use the database you connect to; they do not fetch credentials or select an environment for you.

## Connect

From your allow-listed workstation, use the [deployment guide](../combined-host.md) to set `$PG_TARGET` (server hostname and `sslmode=verify-full`) and `$env:PGSSLROOTCERT` (trusted certificates). From the repository root, run `Set-Location infra\debug` in PowerShell. Then run **one** command for the environment you intend to inspect:

```powershell
# Staging
psql -X -U belle_staging -d "$PG_TARGET dbname=belle_puzzles_staging options='-c default_transaction_read_only=on'"
```

```powershell
# Production
psql -X -U belle_app -d "$PG_TARGET dbname=belle_puzzles options='-c default_transaction_read_only=on'"
```

Enter the login's password at the prompt. In `psql`, run `\conninfo` to confirm the database and user, and `SHOW transaction_read_only;` to check that it says `on`. This prevents accidental edits by default in this session; it doesn't change the runtime role's privileges. For other operators, grant a dedicated `SELECT`-only login rather than sharing runtime credentials.

## Trace a command

At the `psql` prompt:

```text
\i active-hunts.sql
\prompt 'Hunt UUID: ' hunt
\i hunt-nodes.sql
\i pending-work.sql
```

1. **Did `/create` select the hunt?** `active-hunts.sql` shows the active hunt per guild, not archived hunts. At the prompt, paste the `hunt_id` from the target guild's row. Run `\prompt` again to switch hunts.
2. **Was the puzzle saved?** `hunt-nodes.sql` shows its status and whether the Discord channel and Google Sheet are linked. A puzzle row without a sheet means the puzzle was saved but no sheet is linked yet. Rounds do not have sheets.
3. **Is provisioning delayed?** `pending-work.sql` shows up to 25 unfinished Discord or Google jobs, earliest `available_at` first. A future timestamp means the job is not yet due. For retries, check `attempts` and `last_error`. No rows means no outstanding provisioning jobs for that hunt, not proof that a job was created. Discord notification delivery is tracked separately in `integration_events`.

To refresh the queue every five seconds, run:

```text
\set watch_seconds 5
\i pending-work.sql
```

Press `Ctrl+C` to stop, then `\unset watch_seconds` to return to one-shot queries. Use `\q` to disconnect. For the table definitions, see the [PostgreSQL schema](../../packages/puzzlehunt-model/src/postgres/schema.sql).

If the saved state looks right but Discord doesn't reflect it, use the [combined-host log queries](../telemetry.md) to check what the bot actually updated.

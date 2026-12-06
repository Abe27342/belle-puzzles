# Fluid exporter and PostgreSQL importer archive

These tools use **different model revisions**. Run each from the root of its own checkout. Use the Node and pnpm versions in that checkout's root `package.json`. No exported data, credentials, or database are part of the archive.

## Exporter: historical checkout

The exporter that was run is `2417490b90ff646f39c81de9c20054960a2ecdf0` on `abe27342-puzzlehunt-data-exporter`. From the archive checkout:

```powershell
git fetch origin refs/heads/abe27342-puzzlehunt-data-exporter
git worktree add --detach ..\fluid-exporter 2417490b90ff646f39c81de9c20054960a2ecdf0
Set-Location ..\fluid-exporter
pnpm install --frozen-lockfile
pnpm --filter @belle-puzzles/puzzlehunt-model --filter @belle-puzzles/bot run build
pnpm export:hunts --help
```

Help does not connect to Discord or Fluid. An actual export reads **all guilds visible to the bot**. For an authorized test bot and relay only, supply `CLIENT_ID`, `DISCORD_TOKEN`, `FLUID_TENANT_ID` and `FLUID_PRIMARY_KEY` privately in the environment. `USE_LOCAL_SERVICE` selects a local Fluid relay, **not** a local Discord. Run `pnpm export:hunts --output <new-directory>` with a fresh directory outside all checkouts. Treat the output as private. See `packages\bot\README.md` **at the exporter revision** for the manifest and failure semantics.

Historical test result: all six local Fluid tests passed. Two of the sixteen mocked inventory tests expect failure objects without `stack`; this revision includes `stack`. The archived source and assertions are unchanged.

### If the historical branch is unavailable

`source.patch` is the complete plain-text Git tree delta, including the old model changes, build configuration, tests and lockfile. Its base is an ancestor of this archive, so a full clone of the archive is sufficient. From the archive checkout, use a clean worktree; **do not apply the patch to main or the importer**:

```powershell
$patch = (Resolve-Path .\tools\fluid-exporter\source.patch).Path
git worktree add --detach ..\fluid-exporter 51523600b43105693407ee1c09dc4f88be054421
Set-Location ..\fluid-exporter
git apply --index --unidiff-zero $patch
git write-tree
```

The result must be `6c4ce28f17a7a64a316a4258b1becb2cd2b0a2f7`, the tree of the original exporter commit. Use the same install, build and run commands above. No commit or merge is needed.

## Importer: this archive checkout

The importer under `packages\puzzlehunt-model\src\migration` uses the PostgreSQL model from main `68bfeb3846a9f55696554f3d8339a38a41bfacd3`. From the archive root:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @belle-puzzles/puzzlehunt-model run build
pnpm migration:dry-run <export-directory>
```

The dry run validates the manifest and snapshots without writing to a database. For a synthetic rehearsal, set `BELLE_IMPORT_DATABASE_URL` privately to an explicit URL for a **disposable local PostgreSQL database**. Initialize the schema once in the empty database, then import:

```powershell
psql "$env:BELLE_IMPORT_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f packages\puzzlehunt-model\src\postgres\schema.sql
pnpm migration:import <export-directory> --guild <synthetic-guild-id>
```

Repeat `--guild` to select multiple guilds; omitting it processes the inventory. Imports commit per hunt, not per directory: inspect the report even after a nonzero exit. Re-importing the same guild and Fluid source skips an already imported hunt. Keep reports outside Git as they contain identifiers.

To run the synthetic importer tests: `pnpm --filter @belle-puzzles/puzzlehunt-model run test:run src/test/migration`.

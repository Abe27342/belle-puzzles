# Belle Puzzles

This repository hosts packages for the [Belle Puzzles bot and website](https://belle-puzzles.com).

See https://belle-puzzles.com/about for user-facing information.

## Build from a clean checkout

Use Node.js 22.13 or later on the 22.x line, as in CI. See [package.json](package.json)
for other supported versions. From the repository root:

```sh
corepack enable
git submodule update --init # Only required if you need visual rendering of the logic puzzle solvers via penpa
pnpm install
pnpm build
```

The site reads the pinned Penpa submodule when it starts, tests, or builds.
You can skip it if you work only on the bot, document service, or solver package.

Run `pnpm format:check` to check formatting (`pnpm format` to apply it), then
`pnpm lint` after building. `pnpm test` runs the workspace tests; the extension
suite needs `BELLE_CHROMIUM` set to a Chromium or Edge executable that supports
unpacked extensions. Each package guide also has a focused test command.

## Where to start

-   [Website](packages/site/README.md): run the hunt workspace or public solvers locally.
-   [Discord bot](packages/bot/README.md): run Belle on a test server and provision channels and sheets.
-   [Puzzlehunt service](packages/puzzlehunt-service/README.md) and [document model](packages/puzzlehunt-model/README.md): run the PostgreSQL API or use it to read and edit hunts.
-   [Solver](packages/solver/README.md): parse a puzzle and find solutions with Z3.
-   [Chrome extension](packages/extension/README.md): switch between a workspace, its puzzle page, and its sheet.

For deployment, see the [Azure deployment guide](infra/combined-host.md).
The bot and document service share an Azure App Service; the website uses Azure Static Web Apps.

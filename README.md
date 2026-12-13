# Belle Puzzles

This repository hosts packages for the [Belle Puzzles bot and website](https://aka.ms/libracomplexity).

It uses [pnpm](https://pnpm.io/).

The [solver package](packages/solver/README.md) provides the foundation for logic
puzzle solving with Z3.

## Setup

1. Install [Node.js](https://nodejs.org/en/download/) 22.13+ on the 22.x line (as used in CI), 20.19+ on the 20.x line, or 24+. I recommend using [nvm](https://github.com/nvm-sh/nvm) ([windows link](https://github.com/coreybutler/nvm-windows)) to manage node versions.
2. Enable corepack: `corepack enable`
3. Install repo dependencies: `pnpm i`
4. (Optional: only required if you want to render logic puzzle diagrams) Fetch the pinned Penpa renderer for the site: `git submodule update --init`
5. Build: `npm run build`

We use [Prettier](https://prettier.io/) for code formatting. From the repository
root, run `pnpm format` to apply it or `pnpm format:check` to run the same
read-only check as CI.

After building the workspace, run `pnpm lint`. ESLint requires braces around
control-flow bodies and checks for floating promises, async Promise executors,
duplicate object keys, and unsafe control flow in `finally`. Await, return, or
handle a promise; use `void` only for intentional background work.

## Bot Infrastructure

The discord bot is hosted on Azure using a container app. Deployment details can be found in the github workflows folder.

## Website Infrastructure

The website is hosted with azure static web apps. Deployment details can be found in the github workflows folder.

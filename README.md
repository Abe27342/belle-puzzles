# Belle Puzzles

This repository hosts packages for the [Belle Puzzles bot and website](https://aka.ms/libracomplexity).

It uses [pnpm](https://pnpm.io/).

The [solver package](packages/solver/README.md) provides the foundation for logic
puzzle solving with Z3.

## Setup

1. Install [node 20](https://nodejs.org/en/download/) or later. I recommend using [nvm](https://github.com/nvm-sh/nvm) ([windows link](https://github.com/coreybutler/nvm-windows)) to manage node versions.
2. Enable corepack: `corepack enable`
3. Install repo dependencies: `pnpm i`
4. (Optional: only required if you want to render logic puzzle diagrams) Fetch the pinned Penpa renderer for the site: `git submodule update --init`
5. Build: `npm run build`

## Bot Infrastructure

The bot-only deployment uses Azure Container Apps. The [combined App Service deployment](infra/combined-host.md) runs the bot and PostgreSQL puzzlehunt service together.

## Website Infrastructure

The website is hosted with azure static web apps. Deployment details can be found in the github workflows folder.

# Belle Puzzles Website

## Public logic puzzle solvers

The public `/solvers/:puzzle` route provides a client-side logic puzzle solver
powered by Z3. Puzzle input and solving stay in the browser.
Solver input and output use a self-hosted copy of [Monaspace Neon Regular](https://github.com/githubnext/monaspace/tree/f31794b6e9e65698a062262e2f826f679dcb7070)
to align grid symbols, with a system monospace fallback. The [font license](./public/fonts/monaspace/LICENSE.txt) ships alongside the webfont.

## Puzzle workspaces

The hunt viewer and each puzzle's Discord embed have an **Open workspace**
link (`/workspace/:guildId/:puzzleId`). It uses the same Belle login and hunt
permissions as the viewer. The Google Sheet opens in an iframe; **Open puzzle**,
**Open sheet in tab**, and, when available, **Open chat** are ordinary links.
Google sign-in and sheet sharing permissions still apply.

### Optional Chrome tab pairing

1. [Build the extension](../extension/README.md), then at `chrome://extensions`,
   enable **Developer mode**, choose **Load unpacked**, and select `packages/extension/dist`. Refresh
   an already-open Belle page after loading or reloading the extension.
2. Open a workspace link from the viewer or bot. Belle's workspace and the
   external puzzle are paired as normal tabs. Use **Switch to puzzle** or the
   extension shortcut to switch between them. **Toggle split view** pairs or
   separates the tabs visually without navigating either. Native split control
   needs Chrome 155+; configure shortcuts at `chrome://extensions/shortcuts`.
3. To start from a puzzle instead, choose **Set as active hunt** in Belle's
   hunt viewer once. Use the switch shortcut or click the extension toolbar icon on an existing puzzle
   tab. An exact URL match opens its sheet workspace; if there is no unique
   match, choose a puzzle from the active hunt. Query strings and fragments are
   significant. Use **Clear active hunt** to opt out.

The picker (`/workspace/:guildId`) and individual workspace both load puzzles
from the signed-in hunt. For local testing, [run the site against belle-bot](#running-against-deployed-belle-bot),
sign in at `http://localhost:9000/servers`, select a hunt, and choose **Open workspace**
on a puzzle. Start from the local viewer rather than Discord: the bot links to the
production Belle origin.

## Running against a local belle-bot

TODO: restore this flow

First, add the bot to a test server and create a new puzzlehunt (TODO: Make an easy workflow for the bot
to create a local file; don't want the deployed bot responding to commands run on that server)

Then set the following two variables in a .env file:

LOCAL_DISCORD_SERVER_ID
LOCAL_FLUID_FILE_ID

Once complete, you can run the app against a local routerlicious server by running

`npm run start:azure-local`

in one terminal, then starting the dev server with

`npm run start`

Note that this stores the backing puzzlehunt documents in your local routerlicious server.
If you need to use this workflow with the discord bot, you'll also need to add the bot to a test server and create a new puzzlehunt.
The discord bot still needs a mechanism for the deployed bot to ignore commands on local servers, however (or you can just deploy
the commands to a specific server).

## Running against deployed belle-bot

[This guide](https://learn.microsoft.com/en-us/azure/static-web-apps/add-api?tabs=vanilla-javascript) is generally helpful.

Short version of relevant steps:

-   Install the Azure Functions and Azure Static Websites extensions from VS Code
-   Run `npm i -g @azure/static-web-apps-cli`
-   Run `npm run start`
-   Open a browser to `http://localhost:9000`.

This project uses an azure function to fetch tokens for the fluid relay service.
The architecture generally follows [these lines](https://learn.microsoft.com/en-us/azure/azure-fluid-relay/how-tos/azure-function-token-provider).

For additional debugging tips such as how to debug the API, [this doc may be useful](http://learn.microsoft.com/en-us/azure/static-web-apps/local-development).

## Penpa solution diagrams

If you are testing logic puzzle diagrams, the penpa submodule must be cloned.
Before running, testing, or building the site, run `git submodule update --init`
from the repository root, or clone with `--recurse-submodules`.

## TODO

-   Improve puzzle page TreeView performance, right now rerendering behavior is quite egregious (and now that backing data format is tree-based, could actually get pretty efficient incremental inval without too much work)
-   Improve tab navigation on modal editor. May want to use dialog FAST component instead.
-   Improve overall setup running against local server + local bot instance.

# Belle Puzzles for Chrome

## Features

This is the scaffold for the Belle Puzzles companion extension. It can be
loaded in Chrome, but does not yet change the site or manage tabs. It requests
no permissions.

## Local development

1. From the repository root, run `pnpm install`, then `pnpm --filter @belle-puzzles/extension build`.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this package's `dist` directory.
3. After editing the extension, rebuild and click **Reload** on its extension card.

## Architecture

The build compiles [the service worker](src/worker.ts) as an ES module and
copies [the Manifest V3 manifest](manifest.json) alongside it. The manifest's
public key keeps the unpacked extension ID stable across checkout locations.

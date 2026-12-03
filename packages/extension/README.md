# Belle Puzzles for Chrome

## Features

Belle Puzzles pairs a hunt's puzzle page with its spreadsheet workspace. Both stay open as normal browser tabs: switch between them at full width or show them side by side without embedding the hunt website.

-   **Start from Belle or Discord.** Follow a puzzle's **Open workspace** link to open its pair. Reopening the link in the same window focuses the existing workspace.
-   **Start from a puzzle.** Choose **Set as active hunt** on Belle's hunt page once. Then press **Alt+Shift+J** on a puzzle tab to find its workspace. If the URL doesn't identify exactly one puzzle, Belle lets you choose.
-   **Switch tabs or layouts.** Once paired, **Alt+Shift+J** switches tabs instead. Clicking the Belle toolbar icon does the same thing; pin it for one-click access. **Alt+Shift+L** toggles native split view on supported browsers. Full-width switching doesn't require split support.

These are suggested shortcuts. The workspace shows the assigned switch shortcut; use `chrome://extensions/shortcuts` to change it or resolve a conflict. If the toolbar icon shows `!`, hover over it for the error.

## Local development

1. From the repository root, run `pnpm install`, then `pnpm --filter @belle-puzzles/extension build`.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `<belle-puzzles-repository>/packages/extension/dist`.
3. Refresh any open Belle pages. To test pairing locally, [open a puzzle workspace from a signed-in hunt](../site/README.md#optional-chrome-tab-pairing).

After editing the extension, rebuild it, click **Reload** in `chrome://extensions`, and refresh the Belle page.

### Tests

With Node 22+, run `pnpm --filter @belle-puzzles/extension test` from the repository root. To include the browser smoke test, set `BELLE_CHROMIUM` to a Chromium executable that allows `--load-extension`. For example, on Windows:

```powershell
$env:BELLE_CHROMIUM = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
pnpm --filter @belle-puzzles/extension test
```

The smoke test uses a fresh profile and a synthetic localhost page to exercise Chrome's messaging and tab APIs. It does not test the Belle picker UI or contact a puzzle server.

## Architecture

-   **Website integration:** [protocol.ts](src/protocol.ts) is the package's only export. Belle imports the extension ID and message types without loading the worker or depending on Chrome API types. The manifest key keeps the ID stable across unpacked installs.
-   **Pairing and state:** [worker.ts](src/worker.ts) serializes events so concurrent launches cannot overwrite each other's state. [controller.ts](src/controller.ts) tracks the source tab while a picker is open, then keys the pair by window and workspace URL. The active hunt and preferred layout survive browser restarts; tab IDs and pending picker URLs do not.
-   **Route verification:** [routes.ts](src/routes.ts) checks origins and identifies hunt, picker, and workspace pages. Because Chromium can report the original URL after client-side navigation, [workspace-probe.ts](src/workspace-probe.ts) answers route checks from the current top-level Belle document. This classic content script runs only on configured Belle origins. Only the initiating picker can read its pending source URL; no `tabs` or `host_permissions` grant is needed.
-   **Tab operations:** [tabs.ts](src/tabs.ts) handles lookup, focus, and split layout. Before closing a duplicate workspace, the extension verifies it still shows the intended document. To create a native split, it can move the two tabs together, but it won't break an existing split or change either tab's pin or group state.

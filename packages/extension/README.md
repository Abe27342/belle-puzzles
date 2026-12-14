# Belle Puzzles for Chrome

## Features

Open a signed-in hunt on Belle, then click the extension on an original puzzle
page, in a workspace, or on a standalone Google Sheet. Choose **workspace**,
**sheet**, or **original** to focus that destination without reloading it (so a
sheet keeps its current cell). If there is no verified matching tab in the
current window, Belle opens one. The menu also offers reuse across windows.
The extension never closes tabs. A workspace's embedded sheet is not a
standalone sheet tab.

The **counterpart** command (suggested shortcut: **Alt+Shift+J**) goes back to
the original from either solving view, and to your preferred solving view from
the original. Right-click a page for commands, or assign your own keys at
`chrome://extensions/shortcuts`. If a shortcut cannot run, hover over the
toolbar icon marked `!` for the reason.

**Toggle split view** (suggested shortcut: **Alt+Shift+L**) separates the
active split into two tabs, keeping both open and the current pane focused.
This works even for splits you created yourself, without a hunt or tab discovery.
If the current tab isn't split, Belle opens a native puzzle split in the
current window on Chrome 155+ or compatible browsers.
By default the original puzzle is on the **left** and the sheet on the
**right**. Change **Sheet side in split view** in the extension menu to
reverse them. From a workspace or standalone sheet, Split keeps that view;
from the original puzzle, it uses your **Preferred counterpart**.
It reuses a matching tab in the same window or opens the missing side.
Side preferences apply the next time you open a split. Belle never moves
tabs between windows or takes a counterpart out of a different split.

On an unrecognized HTTPS page, **Add as puzzle** and **Add as round** open
Belle's existing form with the page title and URL. Choose the parent and
review the fields in Belle; nothing is submitted automatically. An existing
tab for the selected hunt is reused even in another window. If the hunt is
closed, Belle opens it and waits up to one minute for the signed-in form.
After signing in or changing hunts, retry the command if it expired. If
multiple puzzles use one URL, the menu lists their names instead of guessing.

### Permissions and privacy

The extension runs its site bridge only on Belle. By default it can see the
page on which you invoke it and tabs for which Chrome still grants access.
Enable the optional **tabs** permission in the menu to also find sheets or
hunt pages opened independently (for example, from Discord). Without that
permission, opening another copy is preferable to focusing an unverifiable
tab. No script runs on hunt sites or Google Sheets; the extension doesn't
request browsing history, read sheet contents, sync preferences to a server,
or receive your sign-in token.

## Local development

1. From the repository root, run `pnpm install`, then `pnpm --filter @belle-puzzles/extension build`. For a localhost site use `build:dev` instead; it enables ports 5173, 5174, and 9000 on localhost and 127.0.0.1. The production build does not enable localhost.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this package's `dist` directory.
3. After editing the extension, rebuild, click **Reload** on its extension card, and refresh already-open Belle pages.

Set `BELLE_CHROMIUM` to a Chromium or Edge executable that permits unpacked
extensions, then run `pnpm --filter @belle-puzzles/extension test`. This runs
the controller and real-browser tests, as in CI. The browser tests use a fresh
profile and build into `tests/dist`, leaving your unpacked extension untouched.
Use `test:unit` for just the controller suite without a browser, or `test:chromium`
for just the browser suite.

## Architecture

The [toolbar popup](popup/index.tsx) renders the worker's typed menu view
with React. [Vite](vite.config.ts) bundles the popup and service worker as
separate entries. Only the popup loads React. The content script ships as
a plain script from `public/`. Vite packages the [site's favicon PNGs](../site/public/)
with the extension so the toolbar uses the same artwork offline.

The [service worker](src/worker.ts) serializes toolbar, context-menu, and
keyboard commands. It asks a top-level [Belle-only content script](public/bridge.js)
for the signed-in site's committed directory on demand; the [puzzle association matcher](src/puzzleAssociations.ts)
uses workspace IDs, document IDs, and exact original URLs (including query
and fragment). The site owns all edits. The selected hunt is scoped to the
Belle origin, account, guild, and active hunt ID. A pending launch is held in
`storage.session` for the receiver tab, expires, and is consumed before
delivery. No persistent index of browser tabs or hunt contents is needed.
The manifest key keeps the unpacked extension ID stable across checkouts.

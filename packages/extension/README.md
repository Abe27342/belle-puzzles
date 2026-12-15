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

On an unrecognized HTTPS page, **Add as puzzle** (**Alt+Shift+P**) and **Add as round** (**Alt+Shift+R**) open
Belle's existing form with the page title and URL. Choose the parent and
review the fields in Belle; nothing is submitted automatically. An existing
tab for the selected hunt is reused even in another window. If the hunt is
closed, Belle opens it and waits up to one minute for the signed-in form.
After signing in or changing hunts, retry the command if it expired. If
multiple puzzles use one URL, the menu lists their names instead of guessing.

Chrome allows four suggested shortcuts. To also bind **workspace** and
**original**, assign **Alt+Shift+W** and **Alt+Shift+O** at `chrome://extensions/shortcuts`.

### Permissions and privacy

The extension runs its site bridge only on Belle. By default it can see the
page on which you invoke it and tabs for which Chrome still grants access.
Enable the optional **tabs** permission in the menu to also find sheets or
hunt pages opened independently (for example, from Discord). Without that
permission, opening another copy is preferable to focusing an unverifiable
tab. No script runs on hunt sites or Google Sheets; the extension doesn't
request browsing history, read sheet contents, sync preferences to a server,
or receive your sign-in token. See the [extension privacy policy](../site/public/extension-privacy.html)
for the data used locally and what is passed to Belle when you choose Add.

## Local development

From the repository root, run `pnpm install`, then build either or both variants:

| Variant             | Command                                            | Folder to load under `packages/extension/` | Unpacked extension ID              |
| ------------------- | -------------------------------------------------- | ------------------------------------------ | ---------------------------------- |
| Belle Puzzles       | `pnpm --filter @belle-puzzles/extension build`     | `dist/`                                    | Based on the unpacked folder path  |
| Belle Puzzles (DEV) | `pnpm --filter @belle-puzzles/extension build:dev` | `dev/dist/`                                | `hajldobljdmjcohgdkenjmjkobmlcfdf` |

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**
once per folder. Both copies can stay installed and pinned. The **DEV** icon marks
the copy that also supports ports 5173, 5174, and 9000 on localhost and 127.0.0.1.
Each copy has its own settings and permissions; assign distinct shortcuts at
`chrome://extensions/shortcuts` if you want to use both from the keyboard.

The Web Store assigns the published extension's ID. Only DEV pins its ID with
a manifest key. Settings from the old keyed production build do not transfer to
the new ID. After edits, rebuild and reload the variant you changed, then
refresh already-open Belle pages.

Set `BELLE_CHROMIUM` to a Chromium or Edge executable that permits unpacked
extensions, then run `pnpm --filter @belle-puzzles/extension test`. This runs
the controller and real-browser tests, as in CI. The browser tests use a fresh
profile with both variants loaded from `tests/dist`, leaving your unpacked builds untouched.
Use `test:unit` for just the controller suite without a browser, or `test:chromium`
for just the browser suite.

## Package for the Chrome Web Store

After running the tests above, build and ZIP the production extension from the
repository root (PowerShell):

```powershell
pnpm --filter @belle-puzzles/extension build
if ($LASTEXITCODE -ne 0) { throw 'Extension build failed' }
$dist = '.\packages\extension\dist'
tar.exe -caf "$env:TEMP\belle-puzzles.zip" -C $dist (Get-ChildItem $dist -Name)
```

Use the ZIP with [Google's publishing guide](https://developer.chrome.com/docs/webstore/publish).
The [listing text](store/listing.md), [screenshot](store/navigation.png), and
[reviewer instructions](store/reviewer-instructions.md) are separate from the ZIP.
To refresh the screenshot, set `BELLE_REFRESH_SCREENSHOT=1` for one run of `test:chromium`.

## Architecture

The [toolbar popup](popup/index.tsx) renders the worker's typed menu view
with React. [Vite](vite.config.ts) bundles the popup and service worker as
separate entries. Only the popup loads React and the [shared FAST button and theme](../ui/src).
It follows Chrome's light/dark preference. A [pnpm patch](../../patches)
makes FAST check `:focus-visible` with `CSS.supports()` so the popup can keep its
`default-src 'self'` policy. The content script ships as
a plain script from `public/`. Production uses the [site's favicon PNGs](../site/public/);
development uses the same artwork with a **DEV** overlay from [dev-icons/](dev-icons/).

The [service worker](src/worker.ts) serializes toolbar, context-menu, and
keyboard commands. It asks a top-level [Belle-only content script](public/bridge.js)
for the signed-in site's committed directory on demand; the [puzzle association matcher](src/puzzleAssociations.ts)
uses workspace IDs, document IDs, and exact original URLs (including query
and fragment). The site owns all edits. The selected hunt is scoped to the
Belle origin, account, guild, and active hunt ID. A pending launch is held in
`storage.session` for the receiver tab, expires, and is consumed before
delivery. No persistent index of browser tabs or hunt contents is needed.

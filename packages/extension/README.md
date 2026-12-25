# Belle Puzzles for Chrome

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/belle-puzzles/mhlgiijjddmpflkpnehjlbnpfihjejmc),
then open a hunt on Belle while signed in. Use the extension menu on a puzzle
page, Belle workspace, or standalone Google Sheet to switch between them.
Belle focuses an existing matching tab when it can, so a sheet keeps its
current cell.

| Command               | Suggested shortcut        | What it does                                                                                                                                                                    |
| --------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Counterpart           | Alt+Shift+J               | Switch between the original puzzle and your preferred solving view (workspace or sheet).                                                                                        |
| Toggle split view     | Alt+Shift+L               | Open a puzzle and its solving view side by side, or separate an existing split without closing either tab. Opening a native split requires Chrome 155+ or a compatible browser. |
| Add as puzzle / round | Alt+Shift+P / Alt+Shift+R | On an unrecognized HTTPS page, prefill Belle's form with the title and URL. Choose the parent and review the form; nothing is submitted automatically.                          |

The menu also lets you navigate directly to a workspace, sheet, or original.
Customize shortcuts at `chrome://extensions/shortcuts`.

### Permissions and privacy

The extension runs a content script on Belle, not on hunt sites or Google
Sheets. The optional **tabs** permission lets it find matching tabs opened
independently (for example, from Discord). Without it, Belle may open a new
tab rather than focus one it can't verify. See the
[privacy policy](../site/public/extension-privacy.html) for what is stored locally.

## Load an unpacked build

After `pnpm install` at the repository root, build the variant you need:

| Variant                                                               | Command                                            | Folder to load                |
| --------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------- |
| Production (belle-puzzles.com)                                        | `pnpm --filter @belle-puzzles/extension build`     | `packages/extension/dist`     |
| DEV (also supports localhost and 127.0.0.1 on ports 5173, 5174, 9000) | `pnpm --filter @belle-puzzles/extension build:dev` | `packages/extension/dev/dist` |

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
Both variants can be installed at once; settings and permissions are separate.
After edits, rebuild and reload the variant, then refresh any open Belle pages.

## Test and publish

Run `pnpm --filter @belle-puzzles/extension test:unit` for the controller
tests. For the full suite, set `BELLE_CHROMIUM` to a Chromium or Edge
executable that permits unpacked extensions, then run
`pnpm --filter @belle-puzzles/extension test`.

For the Chrome Web Store, ZIP the **contents** of a fresh production build.
From the repository root in PowerShell:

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

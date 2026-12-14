# Belle Puzzles on the Chrome Web Store

These are release materials, not extension runtime files. Build **production**; do not upload this folder, the development build, or a browser test fixture.

## Listing

- **Name:** Belle Puzzles
- **Summary:** Switch between puzzle pages, Belle workspaces, and Sheets, or add the current page to your hunt.
- **Language:** English
- **Screenshot:** [Navigation in a demo hunt](navigation.png)

Open a signed-in Belle hunt, then use the toolbar, a keyboard shortcut, or the right-click menu to switch between an original puzzle, its Belle workspace and its standalone Google Sheet. A matching open tab keeps your place. On browsers with native split view (Chrome 155+), you can put two views side by side and separate them again without closing either tab.

Found a new puzzle or round? Open the extension on that HTTPS page and choose Add. Belle fills in the title and link; you choose the parent, review the details and decide whether to save. Most commands require a Discord account with access to a Belle hunt. Finding independently opened tabs is optional.

To refresh the screenshot, set `BELLE_REFRESH_SCREENSHOT=1` for one run of `pnpm --filter @belle-puzzles/extension test:chromium` with `BELLE_CHROMIUM` pointing to Chrome for Testing. It captures the production popup over the [synthetic puzzle page](lantern-room.html). Normal test runs leave the image unchanged.

## Privacy tab

**Single purpose:** Help puzzle-hunt solvers open, pair and add the pages associated with their selected Belle hunt.

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Recognize the page where the user invoked Belle and prefill its title and URL on Add. |
| `https://belle-puzzles.com/*` | Locate Belle tabs and connect the site bridge. Only recognized top-level hunt routes are asked for a directory or sent a draft. |
| `storage` | Keep hunt selection and preferences local to the profile; hold a pending command in session storage while a hunt opens. |
| `contextMenus` | Let the user invoke hunt commands from the page or toolbar context menu. |
| `tabs` (optional) | Match URLs of independently opened tabs; requested only when the user enables the feature in the popup. Without it, Belle can open a new copy. |

**Remote code:** No. Scripts ship in the extension. **Policy URL:** `https://belle-puzzles.com/extension-privacy.html`. Confirm it is publicly readable without signing in before submission.

Use the [privacy policy](../../site/public/extension-privacy.html) when completing the data-use disclosures. Account identifiers, browsing activity (tab URLs and titles), and website content (hunt directory and form data) are handled for the features above, including local-only use. Add passes a title and full URL to Belle; the user must submit to save it. The extension does not receive authentication tokens, sell data, or use it for advertising. Recheck the dashboard's current categories and Limited Use statements against the version being submitted.

## Reviewer walkthrough

Before submitting, prepare a **dedicated demo Discord server and Belle hunt** with no access to real team data. Add a round and a puzzle whose original URL is `https://example.org/` and whose workspace and Sheet the reviewer can open. Leave `https://example.com/` unassociated. Verify the setup in a fresh profile with the reviewer's access, not an administrator's. Put the demo hunt URL, access instructions and any necessary test credentials in the dashboard's **Test instructions**, never in this repository or the public listing.

1. Sign in to Belle with the provided demo access and open the demo hunt. In the extension popup, select **Find independently opened tabs**, then decline the browser's permission prompt. The option should remain off; run the rest of the walkthrough without granting it.
2. Visit `https://example.org/`, open the toolbar popup, and choose **Go to Belle workspace**. **Go to original puzzle** takes you back. **Go to standalone sheet** opens the linked demo sheet.
3. On a browser with native split view, choose **Toggle split view** on the original. Invoke it again to separate the two tabs; neither should close.
4. Visit `https://example.com/` and choose **Add this page as a puzzle**. Confirm that the demo hunt's form contains the title and full URL. Cancel; no hunt edit should have been submitted.

## Release checklist

1. Run `pnpm --filter @belle-puzzles/extension test` with `BELLE_CHROMIUM` set to a compatible Chrome for Testing, Chromium or Edge executable. The automated test uses intercepted synthetic documents, not a live hunt.
2. From the repo root, build and ZIP **the contents** of the production output. For example, in PowerShell:

   ```powershell
   pnpm --filter @belle-puzzles/extension build
   if ($LASTEXITCODE -ne 0) { throw 'Extension build failed' }
   $dist = '.\packages\extension\dist'
   tar.exe -caf "$env:TEMP\belle-puzzles.zip" -C $dist (Get-ChildItem $dist -Name)
   ```

   Check that `manifest.json` is at the ZIP root, the name is **Belle Puzzles**, the 128px icon is present, and neither dev origins nor store materials are included. Load the extracted ZIP unpacked in a clean Chrome profile and run the reviewer walkthrough with demo access.
3. When ready, [register the publisher](https://developer.chrome.com/docs/webstore/register), pay the one-time fee, verify its contact email and enable two-step verification. Uploading the ZIP under **New item** creates a draft; it does not submit or publish.
4. On the first draft compare its item ID with the production **unpacked** ID in the [extension README](../README.md). If they differ, use **View public key** on the **Package** tab and [Google's ID alignment procedure](https://developer.chrome.com/docs/extensions/reference/manifest/key) for production. Update the production manifest, test expectation and docs, retest and repackage. Do not change the DEV identity. Warn unpacked users if the production ID changes: settings and optional grants are per ID.
5. Complete **Store listing**, **Privacy**, **Distribution** and **Test instructions**. Choose **Unlisted** for link-based installation or **Private** for restricted testers; both undergo review. Use **Submit for review** only when ready. Turn off automatic publishing to control launch; after approval a deferred item can be published within 30 days. For updates, increase the manifest version and upload a new ZIP to the same item. See [Google's publishing guide](https://developer.chrome.com/docs/webstore/publish).

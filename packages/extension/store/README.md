# Maintainer guide: publishing the Chrome extension

Use this guide to prepare the production package and fill in the Chrome Web Store dashboard. The [listing description](listing.md) is for prospective users. The [reviewer walkthrough](reviewer-instructions.md) goes in the dashboard's private **Test instructions** field.

## Store listing fields

- **Name and summary:** Check `name` and `description` in the [production manifest](../manifest.json); the store reads them from the uploaded package.
- **Detailed description:** Paste the [listing text](listing.md).
- **Language:** English
- **Screenshot:** Upload [the production popup on a demo puzzle](navigation.png).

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

## Prepare reviewer access

1. Prepare a dedicated demo Discord server and Belle hunt, isolated from real team data.
2. Add a round and a puzzle whose original URL is `https://example.org/`. Give the reviewer access to its workspace and Sheet. Leave `https://example.com/` unassociated so the reviewer can try Add.
3. Run the [reviewer walkthrough](reviewer-instructions.md) in a fresh profile using the reviewer's access level. In **Test instructions**, provide that walkthrough along with the demo hunt URL, sign-in instructions and any necessary test credentials. Keep credentials out of the repository and public listing.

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

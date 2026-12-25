# Puzzlehunt document model

`PuzzlehuntModel` represents one hunt: its rounds, puzzles, and edits. The
website uses the browser-safe HTTP client; server-side code can use the
PostgreSQL store against the same documents.

## Open and edit a hunt

Given the Discord server's `guildId` and a function that supplies a current
Discord OAuth token, open the active hunt with the [document service](../puzzlehunt-service/README.md):

```ts
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';

const client = new HttpHuntDocumentClient({
	baseUrl: 'http://localhost:3001',
	getToken: getDiscordAccessToken,
});
const model = new PuzzlehuntModel(client, await client.readActive(guildId));
const updates = client.syncModel(model, { onError: console.error });
try {
	model.addRound('Opening round', 'https://example.org/round');
	await model.flush();
} finally {
	updates.close();
}
```

Edits appear in the model before they are acknowledged. If an acknowledgement
is lost, keep the model and use `retryPending()` to retry the original command,
not a second `addRound`. Closing the subscription stops live updates; it does
not flush edits.

## Select a different hunt

Both the HTTP client and `PostgresPuzzlehuntStore` (`/postgres`) implement
`HuntCollectionClient` (`/document`). Use `list(guildId)` to find the guild's
hunts, `selectActive({ guildId, huntId })` to select an existing one, or
`create(guildId, { name })` to create and select an empty document. Creating a
document doesn't provision Discord or Drive resources. If creation returns an
uncertain result, list the hunts before trying again; creation is not idempotent.

Changing the selection doesn't retarget an open model. Reopen the active hunt
or use `PuzzlehuntModel.load(client, { guildId, huntId })` for a particular hunt.

## Tests

Run `pnpm --filter @belle-puzzles/puzzlehunt-model test` from the repository
root. The tests set up their own databases; no running document service is needed.

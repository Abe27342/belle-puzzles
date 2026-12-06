# @belle-puzzles/puzzlehunt-model

This package hosts the document model for a puzzlehunt.

The bot and website use the same `PuzzlehuntModel` (`/model`). The bot connects
it to PostgreSQL through the `/postgres` store; the website uses the `/http`
client to access the same documents through the puzzlehunt service.

## Creating and selecting persisted hunts

`HuntCollectionClient` (from the `/document` entry point) provides guild-level
operations separate from an already-loaded `IPuzzlehuntModel`.
`PostgresPuzzlehuntStore` (from `/postgres`) and `HttpHuntDocumentClient` (from
`/http`) implement both this capability and the existing document client:

```ts
const created = await client.create(guildId, {
	name: 'Next hunt',
	configuration: { googleFolderId: 'existing-folder-id' }, // optional
});
const model = new PuzzlehuntModel(client, created);
const listing = await client.list(guildId);
const previous = listing.hunts.find((hunt) => !hunt.active);
if (previous) {
	await client.selectActive({ guildId: listing.guildId, huntId: previous.huntId });
}
```

Creation atomically persists an empty, revision-zero hunt and selects it for the
guild. Configuration uses the common `HuntConfiguration` schema; creation does not
provision Discord channels, roles, or Google Drive resources. Listing returns
`{ guildId, hunts: [{ huntId, name, active }] }`, including inactive hunts.
Selecting a hunt validates guild ownership and changes only the active pointer.
Previous documents, revisions, command receipts, and integration work remain
stored. Existing models continue reading and editing their original hunt;
selection does not retarget open models. Use `readActive(guildId)` to resolve the
current selection and `PuzzlehuntModel.load(client, scope)` to reopen any listed hunt.

The PostgreSQL store assumes an initialized schema and caller-authorized guild
access. The HTTP client uses the service's existing Bearer/Service authorization.
Neither adapter automatically retries creation: an uncertain response may have
committed an additional hunt. List hunts and inspect the active selection before
retrying manually. Creation has no idempotency key.

Only the native PostgreSQL store exposes `deleteInactive(scope): Promise<void>`.
It permanently removes an inactive hunt's document, change history, receipts,
and integration jobs and events in one transaction. It never changes the active
selection or calls Discord or Google. The bot must serialize deletion with the
integration worker: deleting queued work cannot recall an external request already
in flight. An active target raises `HuntCommandError` with code `conflict`; a
missing or foreign target raises `not-found`, and a malformed scope raises
`invalid-command`. There is no HTTP deletion endpoint.

## Testing

Run `pnpm --filter @belle-puzzles/puzzlehunt-model test` from the repository
root. The model contract and concurrency tests start their own disposable
PostgreSQL instances; no separately running service is needed.

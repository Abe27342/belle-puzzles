import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { Button } from '../../fast';

export function HuntSaveStatus({
	model,
	navigationBlocked,
}: {
	model: PuzzlehuntModel;
	navigationBlocked?: boolean;
}) {
	const uncertain = model.pendingChanges.some(
		(change) => change.status === 'uncertain'
	);
	const failure = model.failures.at(-1);
	return (
		<>
			{model.isPending && (
				<p role={uncertain || navigationBlocked ? 'alert' : 'status'}>
					{uncertain
						? 'You may have unsaved changes. Try again before leaving the page.'
						: navigationBlocked
						? 'Your changes are still saving. Please wait before leaving.'
						: 'Saving changes...'}
				</p>
			)}
			{uncertain && (
				<Button
					onClick={() => {
						// The model publishes retry failures to the alert below.
						void model
							.retryPending()
							.catch((error) =>
								console.warn(
									'Could not confirm puzzlehunt save.',
									error
								)
							);
					}}
				>
					Retry save
				</Button>
			)}
			{failure && (
				<p role="alert">
					{failure.request
						? "Your change wasn't saved: "
						: "Couldn't refresh the hunt: "}
					{failure.error.message}
				</p>
			)}
		</>
	);
}

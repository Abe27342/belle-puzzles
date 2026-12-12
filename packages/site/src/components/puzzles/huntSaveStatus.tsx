import { useId } from 'react';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { ErrorMessage } from '../errorMessage';

export function HuntSaveStatus({
	model,
	navigationBlocked,
}: {
	model: PuzzlehuntModel;
	navigationBlocked?: boolean;
}) {
	const uncertaintyId = useId();
	const uncertain = model.pendingChanges.some(
		(change) => change.status === 'uncertain'
	);
	const failure = model.failures.at(-1);
	return (
		<div
			className={
				model.isPending || failure ? 'hunt-save-feedback' : undefined
			}
		>
			<span role="status">
				{model.isPending &&
					!uncertain &&
					!navigationBlocked &&
					'Saving changes...'}
			</span>
			{model.isPending && !uncertain && navigationBlocked && (
				<p role="alert">
					Your changes are still saving. Please wait before leaving.
				</p>
			)}
			{uncertain && (
				<>
					<ErrorMessage id={uncertaintyId}>
						You may have unsaved changes. Keep this hunt open and use
						Retry save to confirm the original change.
					</ErrorMessage>
					<button
						type="button"
						aria-describedby={uncertaintyId}
						onClick={() => {
							// The model publishes retry failures to the alert below.
							void model.retryPending().catch((error) =>
								console.warn(
									'Could not confirm puzzlehunt save.',
									error
								)
							);
						}}
					>
						Retry save
					</button>
				</>
			)}
			{failure && (
				<ErrorMessage>
					{failure.request
						? "Your change wasn't saved: "
						: "Couldn't refresh the hunt: "}
					{failure.error.message}{' '}
					{failure.request
						? 'Review the hunt before submitting the edit again.'
						: 'Check your connection and reopen the hunt once pending saves are confirmed.'}
				</ErrorMessage>
			)}
		</div>
	);
}

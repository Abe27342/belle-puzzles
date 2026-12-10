import * as React from 'react';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { Button } from '../../fast';

export function HuntSaveStatus({
	postgresModel,
	navigationBlocked,
}: {
	postgresModel: PuzzlehuntModel;
	navigationBlocked?: boolean;
}) {
	const uncertain = postgresModel?.pendingChanges.some(
		(change) => change.status === 'uncertain'
	);
	const failure = postgresModel?.failures.at(-1);
	return (
		<>
			{postgresModel.isPending && (
				<p
					role={
						uncertain || navigationBlocked
							? 'alert'
							: 'status'
					}
				>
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
						// The model publishes the outcome for the status above and error below.
						void postgresModel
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

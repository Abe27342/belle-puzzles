import { useId } from 'react';
import { ErrorMessage } from '../errorMessage';
import { useHuntSession } from './huntSession';

const notices = {
	connecting: 'Connecting to live updates...',
	reconnecting: 'Reconnecting to live updates...',
	live: '',
	unavailable: 'Live updates unavailable. This hunt may be out of date.',
	offline:
		'You are offline. Live updates unavailable. This hunt may be out of date.',
};

export function HuntStatus() {
	const {
		postgresModel: model,
		navigationBlocked,
		syncStatus,
	} = useHuntSession();
	const uncertaintyId = useId();
	if (!model) {
		return null;
	}
	const notice = syncStatus && notices[syncStatus];
	const uncertain = model.pendingChanges.some(
		(change) => change.status === 'uncertain'
	);
	// Refresh errors use the live notice, which clears on successful recovery.
	const failure = model.failures.filter((item) => item.request).at(-1);
	return (
		<div
			className={
				model.isPending || failure || notice
					? 'hunt-save-feedback'
					: undefined
			}
		>
			<span role="status">
				{notice && <span>{notice} </span>}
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
						You may have unsaved changes. Keep this hunt open and
						use Retry save to confirm the original change.
					</ErrorMessage>
					<button
						type="button"
						aria-describedby={uncertaintyId}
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
					</button>
				</>
			)}
			{failure && (
				<ErrorMessage>
					Your change wasn't saved: {failure.error.message} Review the
					hunt before submitting the edit again.
				</ErrorMessage>
			)}
		</div>
	);
}

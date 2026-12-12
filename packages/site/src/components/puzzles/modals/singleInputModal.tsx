import * as React from 'react';
import { Card, Button, Dialog } from '../../../fast';
import { ErrorMessage } from '../../errorMessage';

export type InputResult =
	| { type: 'success' }
	// displayMessage will be propagated to the user.
	| { type: 'error'; displayMessage: string };

export interface EditDialogActions {
	close(): void;
	canSubmit: boolean;
	/** Close on local acceptance; otherwise return the error to show in the form. */
	submitEdit(edit: () => InputResult | void): string | undefined;
}

export interface SingleInputModalProps extends EditDialogActions {
	title: string;
	description: string;
	placeholderText: string;
	confirmText: string;
	validateInput(input: string): string | undefined;
	processInput(input: string): void;
}

export const SingleInputModal: React.FC<SingleInputModalProps> = ({
	title,
	description,
	placeholderText,
	confirmText,
	validateInput,
	processInput,
	close,
	canSubmit,
	submitEdit,
}) => {
	const errorId = React.useId();
	const [content, setContent] = React.useState('');
	const [submitted, setSubmitted] = React.useState(false);
	const [submitError, setSubmitError] = React.useState<string>();
	const inputError = submitted ? validateInput(content) : undefined;
	const message = inputError ?? submitError;

	return (
		<Dialog
			modal
			className="modal"
			aria-label={title}
			style={
				{
					'--dialog-width': '480px',
					'--dialog-height': '320px',
				} as any /* these are custom properties on fast components */
			}
		>
			<Card
				style={{ overflow: 'auto' }}
				/* prevent light-dismiss */
				onClick={(event) => event.stopPropagation()}
			>
				<h1>{title}</h1>
				<p>{description}</p>
				<input
					required
					className="site-edit-field"
					aria-label={placeholderText}
					aria-invalid={inputError ? true : undefined}
					aria-describedby={inputError ? errorId : undefined}
					onChange={(event) => {
						setContent(event.target.value);
						setSubmitError(undefined);
					}}
					placeholder={placeholderText}
					value={content}
				/>
				{message && (
					<ErrorMessage id={errorId}>{message}</ErrorMessage>
				)}
				<p>
					<Button appearance="neutral" onClick={close}>
						Cancel
					</Button>{' '}
					<Button
						appearance="accent"
						onClick={() => {
							setSubmitted(true);
							if (!validateInput(content))
								setSubmitError(
									submitEdit(() => processInput(content))
								);
						}}
						disabled={!canSubmit}
					>
						{confirmText}
					</Button>
				</p>
			</Card>
		</Dialog>
	);
};

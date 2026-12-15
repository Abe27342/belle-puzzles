import { createRoot } from 'react-dom/client';
import { Button } from '@belle-puzzles/ui/button';
import { followSystemColorScheme } from '@belle-puzzles/ui/theme';
import { commandLabels, type ExtensionCommand } from '../src/menu';
import { usePopup } from './usePopup';
import '../popup.css';

function Popup() {
	const {
		view,
		busy,
		error,
		shortcuts,
		tabAccess,
		retry,
		run,
		save,
		changeAccess,
		openShortcuts,
	} = usePopup();
	return (
		<main>
			<h1>{chrome.runtime.getManifest().name}</h1>
			<p id="status" role="status">
				{view && view.selected !== null && !view.enabled.length && (
					<strong id="blocked">Commands unavailable. </strong>
				)}
				<span id="message">
					{view?.status ??
						(busy
							? 'Checking this page…'
							: 'Could not check this page.')}
				</span>
			</p>
			{view && !view.hunts.length && (
				<a
					id="connect"
					href="https://belle-puzzles.com/servers"
					target="_blank"
					rel="noopener noreferrer"
				>
					Choose a server on Belle to open your hunt
				</a>
			)}
			<p id="error" role="alert">
				{error}
			</p>
			{!view && !busy && (
				<Button type="button" onClick={retry}>
					Check again
				</Button>
			)}
			<fieldset disabled={busy || !view}>
				<legend>Commands</legend>
				<ul id="action-list">
					{(Object.keys(commandLabels) as ExtensionCommand[]).map(
						(command) => (
							<li key={command}>
								<Button
									type="button"
									data-command={command}
									disabled={
										busy || !view?.enabled.includes(command)
									}
									onClick={() => run(command)}
								>
									{commandLabels[command]}
									<kbd slot="end">
										{
											shortcuts.find(
												(k) => k.name === command
											)?.shortcut
										}
									</kbd>
								</Button>
							</li>
						)
					)}
				</ul>
			</fieldset>
			<fieldset disabled={busy || !view}>
				<legend>Hunt settings</legend>
				<label className="row">
					Hunt
					<select
						id="hunt"
						value={view?.selected ?? ''}
						disabled={!view?.hunts.length}
						onChange={(e) => save({ hunt: e.target.value })}
					>
						{!view?.selected && (
							<option value="" disabled>
								{view?.hunts.length
									? 'Choose a hunt…'
									: 'No hunts available'}
							</option>
						)}
						{view?.hunts.map((h) => (
							<option key={h.key} value={h.key}>
								{h.name}
							</option>
						))}
					</select>
				</label>
				<label className="row">
					Preferred counterpart
					<select
						id="preferred"
						value={view?.preferred ?? 'workspace'}
						onChange={(e) =>
							save({
								preferred:
									e.target.value === 'sheet'
										? 'sheet'
										: 'workspace',
							})
						}
					>
						<option value="workspace">Belle workspace</option>
						<option value="sheet">Standalone sheet</option>
					</select>
				</label>
				<label className="row">
					Sheet side in split view
					<select
						id="sheet-side"
						value={view?.sheetSide ?? 'right'}
						onChange={(e) =>
							save({
								sheetSide:
									e.target.value === 'left'
										? 'left'
										: 'right',
							})
						}
					>
						<option value="right">Right</option>
						<option value="left">Left</option>
					</select>
				</label>
				<label>
					<input
						type="checkbox"
						checked={view?.otherWindows ?? false}
						onChange={(e) =>
							save({ otherWindows: e.target.checked })
						}
					/>{' '}
					Reuse tabs in other windows
				</label>
			</fieldset>
			<label>
				<input
					type="checkbox"
					id="tabs"
					aria-describedby="tabs-help"
					disabled={busy}
					checked={tabAccess}
					onChange={(e) => changeAccess(e.target.checked)}
				/>{' '}
				Find independently opened tabs
			</label>
			<p id="tabs-help">
				Optional: lets Belle read tab URLs and titles to find an
				existing puzzle or sheet.
			</p>
			<Button type="button" disabled={busy} onClick={openShortcuts}>
				Manage keyboard shortcuts
			</Button>
			<p>
				<a
					href="https://belle-puzzles.com/extension-privacy.html"
					target="_blank"
					rel="noopener noreferrer"
				>
					Extension privacy policy
				</a>
			</p>
		</main>
	);
}

followSystemColorScheme();
createRoot(document.getElementById('root')!).render(<Popup />);

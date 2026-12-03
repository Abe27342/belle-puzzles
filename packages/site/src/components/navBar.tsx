import * as React from 'react';
import { fillColor, neutralPalette } from '@microsoft/fast-components';
import { headerPalette } from '../fast/design';
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router-dom';
import { getMicrosoftUser, isLoggedInToDiscord } from '../store/auth';
import { useAppSelector } from '../store/hooks';
import { type User, useGetUserQuery } from '../services/discordApi';

const destinations = [
	['/home', 'Home'],
	['/about', 'About'],
	['/servers', 'Puzzlehunt Viewer'],
	['/solvers', 'Logic Puzzle Solvers'],
] as const;

export const NavBar: React.FC = () => {
	const solverLayout = useMatch('/solvers/*');
	const content = (
		<>
			<SiteHeader onSolverPage={!!solverLayout} />
			<Outlet />
		</>
	);
	return solverLayout ? (
		<div className="solver-site-layout">{content}</div>
	) : (
		content
	);
};

/**
 * Manages a header disclosure's open state. Attach `container` to the
 * element containing the panel and `trigger` to its toggle button.
 * The panel closes on navigation, a pointer press outside the container, or a
 * change between compact and expanded layouts. Escape closes it and returns
 * focus to the toggle button.
 */
function useNavigationDisclosure<T extends HTMLElement>() {
	const [open, setOpen] = React.useState(false);
	const container = React.useRef<T>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const location = useLocation();

	React.useEffect(() => setOpen(false), [location.key]);
	React.useEffect(
		function useSoftDismiss() {
			if (!open) return;
			const dismissOutside = (event: PointerEvent) => {
				if (
					event.target instanceof Node &&
					!container.current?.contains(event.target)
				)
					setOpen(false);
			};
			const dismissOnEscape = (event: KeyboardEvent) => {
				if (event.key === 'Escape') {
					setOpen(false);
					trigger.current?.focus();
				}
			};
			const expanded = window.matchMedia('(min-width: 50rem)');
			const dismissOnResize = () => setOpen(false);
			expanded.addEventListener('change', dismissOnResize);
			document.addEventListener('pointerdown', dismissOutside);
			document.addEventListener('keydown', dismissOnEscape);
			return () => {
				expanded.removeEventListener('change', dismissOnResize);
				document.removeEventListener('pointerdown', dismissOutside);
				document.removeEventListener('keydown', dismissOnEscape);
			};
		},
		[open]
	);
	return { open, setOpen, container, trigger };
}

function SiteHeader({ onSolverPage }: { onSolverPage: boolean }) {
	const {
		open,
		setOpen,
		container: header,
		trigger,
	} = useNavigationDisclosure<HTMLElement>();
	const panelId = React.useId();
	React.useLayoutEffect(
		function applyHeaderSurface() {
			const element = header.current!;
			const page = element.parentElement!;
			neutralPalette.setValueFor(element, headerPalette);
			// Start at the brand swatch and move only as far as the page contrast requires.
			fillColor.setValueFor(element, () =>
				headerPalette.colorContrast(
					fillColor.getValueFor(page),
					3,
					headerPalette.closestIndexOf(headerPalette.source)
				)
			);
			return () => {
				fillColor.deleteValueFor(element);
				neutralPalette.deleteValueFor(element);
			};
		},
		[header]
	);
	return (
		<header className="site-header" ref={header}>
			<Link
				className="site-brand"
				to="/home"
				reloadDocument={onSolverPage}
			>
				Belle Puzzles Bot
			</Link>
			<button
				className="site-nav-toggle"
				type="button"
				ref={trigger}
				aria-label="Main navigation"
				aria-expanded={open}
				aria-controls={panelId}
				onClick={() => setOpen(!open)}
			>
				<svg
					aria-hidden="true"
					width="24"
					height="24"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
				>
					<path
						d={
							open
								? 'M5 5l14 14M19 5L5 19'
								: 'M3 5h18M3 12h18M3 19h18'
						}
					/>
				</svg>
			</button>
			<div className="site-nav-panel" id={panelId} data-open={open}>
				<nav aria-label="Primary">
					{destinations.map(([path, label]) => (
						<NavLink
							key={path}
							to={path}
							reloadDocument={
								onSolverPage !== (path === '/solvers')
							}
							onClick={() => setOpen(false)}
						>
							{label}
						</NavLink>
					))}
				</nav>
				<AccountNavigation onNavigate={() => setOpen(false)} />
			</div>
		</header>
	);
}

function AccountNavigation({ onNavigate }: { onNavigate: () => void }) {
	const onSolverPage = !!useMatch('/solvers/*');
	const discordConnected = useAppSelector(isLoggedInToDiscord);
	const user = useAppSelector(getMicrosoftUser);
	if (!discordConnected || !user) {
		return (
			<NavLink
				to="/login"
				reloadDocument={onSolverPage}
				onClick={onNavigate}
			>
				{discordConnected || user ? 'Finish sign-in' : 'Sign in'}
			</NavLink>
		);
	}
	return (
		<AccountsDisplay
			microsoftName={user.userDetails}
			reloadDocument={onSolverPage}
			onNavigate={onNavigate}
		/>
	);
}

function AccountsDisplay({
	microsoftName,
	reloadDocument,
	onNavigate,
}: {
	microsoftName: string;
	reloadDocument: boolean;
	onNavigate: () => void;
}) {
	const { open, setOpen, container, trigger } =
		useNavigationDisclosure<HTMLDivElement>();
	const panelId = React.useId();
	const { data: discord, isError } = useGetUserQuery();
	const avatar = discord?.avatar
		? `https://cdn.discordapp.com/avatars/${discord.id}/${discord.avatar}.png?size=64`
		: undefined;
	return (
		<div className="site-account" ref={container}>
			<button
				className="site-account-toggle"
				type="button"
				ref={trigger}
				aria-controls={panelId}
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				<AccountAvatar src={avatar} /> Account{' '}
				<span aria-hidden="true">{open ? '▴' : '▾'}</span>
			</button>
			<div className="site-account-panel" id={panelId} data-open={open}>
				<dl>
					<dt>Discord</dt>
					<dd className="site-discord-identity">
						<AccountAvatar src={avatar} />
						{discord ? (
							<DiscordProfileLink user={discord} />
						) : (
							<span>
								{isError
									? 'Connected (profile unavailable)'
									: 'Connected (loading profile…)'}
							</span>
						)}
					</dd>
					<dt>Microsoft</dt>
					<dd>{microsoftName}</dd>
				</dl>
				<Link
					to="/logout"
					reloadDocument={reloadDocument}
					onClick={onNavigate}
				>
					Sign out
				</Link>
			</div>
		</div>
	);
}

function DiscordProfileLink({ user }: { user: User }) {
	return (
		<a href={`https://discord.com/users/${user.id}`}>
			{user.global_name && user.global_name !== user.username && (
				<span>{user.global_name}</span>
			)}
			<span>@{user.username}</span>
		</a>
	);
}

function AccountAvatar({ src }: { src?: string }) {
	const [failed, setFailed] = React.useState<string>();
	return src && src !== failed ? (
		<img
			className="site-account-avatar"
			alt=""
			crossOrigin="anonymous"
			src={src}
			onError={() => setFailed(src)}
		/>
	) : (
		<svg
			className="site-account-avatar"
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
		>
			<circle cx="12" cy="8" r="4" />
			<path d="M4 21a8 8 0 0116 0" />
		</svg>
	);
}

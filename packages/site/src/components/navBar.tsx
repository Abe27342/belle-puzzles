import * as React from 'react';
import {
	baseLayerLuminance,
	StandardLuminance,
} from '@microsoft/fast-components';
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router-dom';
import { getMicrosoftUser, isLoggedIn } from '../store/auth';
import { useAppSelector } from '../store/hooks';
import { DiscordProfile } from './discordProfile';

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
			<SiteHeader />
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
 * Manages the compact navigation menu's open state. Attach `header` to the
 * element containing the menu and `trigger` to its toggle button.
 * The menu closes on navigation, a pointer press outside the header, or a
 * change between compact and expanded layouts. Escape closes it and returns
 * focus to the toggle button.
 */
function useNavigationDisclosure() {
	const [open, setOpen] = React.useState(false);
	const header = React.useRef<HTMLElement>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const location = useLocation();

	React.useEffect(() => setOpen(false), [location.key]);
	React.useEffect(
		function useSoftDismiss() {
			if (!open) return;
			const dismissOutside = (event: PointerEvent) => {
				if (
					event.target instanceof Node &&
					!header.current?.contains(event.target)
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
	return { open, setOpen, header, trigger };
}

function SiteHeader() {
	const { open, setOpen, header, trigger } = useNavigationDisclosure();
	const panelId = React.useId();
	React.useLayoutEffect(
		function applyHeaderTheme() {
			const element = header.current!;
			baseLayerLuminance.setValueFor(element, StandardLuminance.DarkMode);
			return () => {
				baseLayerLuminance.deleteValueFor(element);
			};
		},
		[header]
	);
	return (
		<header className="site-header" ref={header}>
			<Link className="site-brand" to="/home">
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
	const loggedIn = useAppSelector(isLoggedIn);
	const user = useAppSelector(getMicrosoftUser);
	const accountText = user
		? `Microsoft user: ${user.userDetails}`
		: 'Not logged in to Microsoft.';
	return (
		<div className="site-account">
			<div className="site-account-details">
				<DiscordProfile />
				<span title={accountText}>{accountText}</span>
			</div>
			<NavLink to={loggedIn ? '/logout' : '/login'} onClick={onNavigate}>
				{loggedIn ? 'Logout' : 'Login'}
			</NavLink>
		</div>
	);
}

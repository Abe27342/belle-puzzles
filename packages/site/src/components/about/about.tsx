import { useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import { chromeExtensionStoreUrl } from '../../chromeExtension';
import { useDocumentTitle } from '../../useDocumentTitle';
import { GuideFigure } from './guideFigure';
import overviewUrl from './assets/hunt-overview.webp';
import discordChannelsUrl from './assets/discord-hunt-channels.webp';
import discordCardUrl from './assets/discord-puzzle-card.webp';
import addPuzzlesUrl from './assets/add-puzzles.webp';
import workspaceToolbarUrl from './assets/workspace-toolbar.webp';
import extensionUrl from '../../../../extension/store/navigation.png';
import './about.css';

export function About() {
	useDocumentTitle('About');
	useLayoutEffect(() => {
		// On a direct link, the browser looks for the fragment before React renders the guide.
		if (window.location.hash) {
			document
				.getElementById(window.location.hash.slice(1))
				?.scrollIntoView();
		}
	}, []);
	return (
		<main className="site-page about">
			<h1>About Belle Puzzles</h1>
			<p>
				In puzzlehunts like the{' '}
				<a href="https://puzzles.mit.edu/">MIT Mystery Hunt</a> and{' '}
				<a href="https://aka.ms/puzzlehunt">Microsoft Puzzlehunt</a>, a
				team may be working on a many different puzzles at once. The
				Libra Complexity team built Belle with a reasonable set of
				opinionated tooling choices on how that collaboration looks,
				with the goal of minimizing time spent on bookkeeping and
				"catching up" for newcomers.{' '}
			</p>

			<p>
				Starting with a new Discord server?{' '}
				<Link to="/about/setup">Set up Belle for your team</Link>.
				Already solving?{' '}
				<a href="#chrome-extension">Use the Chrome extension</a> to move
				between a puzzle and its sheet.
			</p>

			<h2>How Belle organizes a hunt</h2>
			<p>
				Belle assumes teams will use Discord and Google Sheets to
				facilitate collaboration. Hunts are organized into a{' '}
				<a href="https://en.wikipedia.org/wiki/Tree_(abstract_data_type)">
					tree
				</a>{' '}
				of <i>rounds</i> and <i>puzzles</i>. More exotic puzzlehunt
				structures can be mapped some way onto this model, and this
				organization lets solvers use familiar treeview UX to navigate
				the current state of the hunt. Rounds are collections of puzzles
				and other rounds, and are useful chiefly as an organizational
				tool. Puzzles have associated Google Sheets and can be marked
				solved with an answer. Belle provides several different means of
				interacting with this hunt structure, which will be covered
				later.
			</p>
			<p>
				For example, consider a puzzlehunt with two rounds of three
				puzzles each. In Belle's web interface, this hunt looks like:
			</p>
			<GuideFigure
				src={overviewUrl}
				width={1904}
				height={1176}
				loading="eager"
				alt="North Coast Hunt with two rounds expanded to show puzzle names, progress notes, and answers"
			>
				In North Coast Hunt, the Keeper's Log round has three puzzles.
				The team has solved Sea Glass Alphabet and is still extracting
				an answer from The Lantern Room.
			</GuideFigure>
			<p>
				In Discord, each round has a category and each puzzle has a text
				channel in its round's category. The six puzzles above give the
				team six places to talk without one solve interrupting another.
			</p>
			<GuideFigure
				src={discordChannelsUrl}
				width={281}
				height={274}
				alt="Discord sidebar with three puzzle channels under Keeper's Log and three under Soundings. Sea Glass Alphabet and Lead Line have solved prefixes."
			>
				Compare Sea Glass Alphabet in the two views: the website shows
				its answer, TIDEPOOL, and Discord marks its channel with the
				prefix <code>solved-</code>.
			</GuideFigure>
			<p>
				Belle also creates a Google Sheet for each puzzle based on a
				common template that includes various useful named functions for
				puzzles. This sheet can be accessed directly or using Belle's{' '}
				<a href="#workspace">workspace</a> page.
			</p>

			<h2>Three ways to work on the same hunt</h2>
			<p>
				Modify the hunt from wherever you're already working. Belle
				synchronizes changes seamlessly between Discord and the website.
			</p>
			<nav aria-label="Ways to use Belle">
				<ul>
					<li>
						<a href="#commands">Type a Discord slash command</a>
					</li>
					<li>
						<a href="#cards">Use a pinned Discord card</a>
					</li>
					<li>
						<a href="#website">Work on the website</a>
					</li>
				</ul>
			</nav>
			<h3 id="commands">Discord slash commands</h3>
			<p>
				From The Lantern Room's channel, run <code>/update_status</code>{' '}
				with a note such as &ldquo;Five signals decoded; need
				extraction.&rdquo; The channel tells Belle which puzzle to
				update. Use <code>/solve</code> with the confirmed answer, or{' '}
				<code>/unsolve</code> to undo a solve recorded by mistake. When
				new puzzles unlock, <code>/add_round</code> and{' '}
				<code>/add_puzzle</code> add them to the hunt.
			</p>
			<h3 id="cards">Pinned Discord cards</h3>
			<p>
				Open the pinned message in The Lantern Room's channel. Its card
				shows the current status alongside links to the puzzle, sheet,
				and <a href="#workspace">Belle workspace</a>.
			</p>
			<GuideFigure
				src={discordCardUrl}
				width={484}
				height={250}
				alt="Belle's Discord card for The Lantern Room in Keeper's Log shows the same status as the hunt overview: Five signals decoded; need extraction."
			>
				Choose <strong>Update status</strong> to leave the next solver a
				note, or <strong>Solve</strong> to enter an answer.
			</GuideFigure>
			<p>
				Six channels are easy to scan. In a hunt with a hundred puzzles,
				a solver working on just The Lantern Room and The Fog Bell may
				want only those two conversations in their sidebar. On the
				pinned card in the round's index channel, select{' '}
				<strong>Choose channels</strong> and pick those puzzles. Belle
				uses Discord roles to make that choice personal; your teammates
				keep their own views. Belle also offers roles to view broader
				contexts, including "all puzzles for the round" and "all puzzles
				for the hunt" roles.
			</p>
			<p>
				A solver coordinating Keeper's Log can instead follow the whole
				round, or choose access to the whole hunt. These roles add to
				individual puzzle choices: to narrow your view again, turn off
				the broader roles and keep the puzzles you picked.
			</p>
			<h3 id="website">The Belle website</h3>
			<p>
				<Link to="/servers">Open the Puzzlehunt Viewer</Link>, sign in
				with Discord, and choose your team's server. Browse the round
				tree or switch to <strong>Recent status changes</strong> to see
				which puzzles could use a hand.
			</p>
			<GuideFigure
				src={addPuzzlesUrl}
				width={1408}
				height={1000}
				alt="Add puzzles dialog with Soundings selected as the parent round and three puzzle names and URLs ready to submit"
			>
				To add several puzzles at once, choose{' '}
				<strong>Manage round</strong>, then <strong>Add Puzzle</strong>.
			</GuideFigure>

			<h4 id="workspace">Inside a puzzle workspace</h4>
			<p>
				Choose <strong>Open on belle-puzzles</strong> on The Lantern
				Room's Discord card, or select its name in the hunt tree. Both
				open the puzzle's workspace. The shared Google Sheet fills the
				page, so you can edit alongside a teammate who opened the sheet
				directly in Google Sheets.
			</p>
			<p>
				Select the <strong>Belle</strong> tab at the top to reveal the
				toolbar. The puzzle name opens the original puzzle,{' '}
				<strong>Switch puzzle</strong> lets you search for another
				workspace, and <strong>Puzzle actions</strong> lets you jump to
				the Discord channel or record a solve. Select the back arrow to
				return to the hunt overview.
			</p>
			<GuideFigure
				src={workspaceToolbarUrl}
				width={1324}
				height={225}
				alt="The Lantern Room spreadsheet with the Belle toolbar expanded at the top and the grid visible below."
			>
				Click back into the sheet and the toolbar folds away, leaving
				only the Belle tab. You can drag the tab along the top edge if
				it covers a Sheets control you use.
			</GuideFigure>

			<h2 id="chrome-extension">
				Use the Belle Puzzles Chrome extension
			</h2>
			<p>
				Belle Puzzles has an optional chrome extension which helps with
				tab management and provides a fast path to add the currently
				open page as a round or puzzle. To get started,{' '}
				<a href={chromeExtensionStoreUrl}>
					Install Belle Puzzles from the Chrome Web Store
				</a>
				, then <Link to="/servers">open your hunt in Belle</Link> and
				sign in with Discord if prompted. Open the extension menu and
				tweak its settings to match your preferences. Once the extension
				knows which hunt you're using, it can reopen the hunt when a
				command needs it.
			</p>
			<p>By default,</p>
			<ol>
				<li>
					<kbd>Shift+Alt+J</kbd> toggles between the original puzzle
					page and your preferred view (Belle workspace or native
					Google Sheet)
				</li>
				<li>
					<kbd>Shift+Alt+L</kbd> shows the puzzle and the sheet
					side-by-side using Chrome's native split view; press again
					to separate them
				</li>
				<li>
					From a new puzzle or round page, press{' '}
					<kbd>Shift+Alt+P</kbd> (puzzle) and <kbd>Shift+Alt+R</kbd>{' '}
					(round). Belle opens the Add form with the page title and
					URL, or adds a row to a form of the same kind that is
					already open.
				</li>
				<li>
					<kbd>Shift+Alt+R</kbd> pre-fills or appends a row to an
					active "add round" form on the hunt website.
				</li>
			</ol>
			<p>
				All navigation prefers to focus existing tabs you have open
				rather than opening new ones. The add-puzzle and add-round
				shortcuts use the document title set in the DOM, so be sure to
				check they are reasonable before submitting the form.
			</p>
			<GuideFigure
				src={extensionUrl}
				width={1280}
				height={800}
				alt="Belle's extension menu on The Lantern Room, with commands for its workspace, sheet, and split view"
			>
				All of these keybinds are easily changeable by opening the
				extension menu and selecting{' '}
				<strong>Manage keyboard shortcuts</strong>. You can additionally
				bind commands to take you directly to a specific view, such as
				the Belle workspace or the standalone sheet.
			</GuideFigure>
			<p>
				By default, the extension is only able to navigate or reason
				about tabs it opens itself. Enable{' '}
				<strong>Find independently opened tabs</strong> to let Belle
				find and focus any tab you open instead of opening another copy.
				This permission is optional; see the{' '}
				<a href="/extension-privacy.html">extension privacy policy</a>{' '}
				for details.
			</p>

			<h2>Try a logic puzzle</h2>
			<p>
				The <Link to="/solvers">logic puzzle solvers</Link> are open to
				anyone. Pick a puzzle type and try its example or enter your own
				grid. Solving runs in your browser without a Discord login.
			</p>
			<p>
				Belle is open source. You can{' '}
				<a href="https://github.com/Abe27342/belle-puzzles">
					find the code and report issues on GitHub
				</a>
				.
			</p>
		</main>
	);
}

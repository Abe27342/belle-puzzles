import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../../useDocumentTitle';
import { GuideFigure } from './guideFigure';
import driveUrl from './assets/google-drive-example.png';
import addRoundUrl from './assets/add-round-example.png';
import addPuzzleUrl from './assets/add-puzzle-example.png';
import './about.css';

export function HuntSetup() {
	useDocumentTitle('Set up a hunt');
	return (
		<main className="site-page about">
			<h1>Set up Belle on a new Discord server</h1>
			<p>
				These steps are for the organizer. You'll need permission to
				install an app on your team's Discord server and a Google Drive
				folder where the team can edit puzzle sheets.
			</p>

			<h2>1. Invite Belle to the server</h2>
			<p>
				On <Link to="/home">Belle's home page</Link>, choose{' '}
				<strong>Install on Discord</strong>. Select the team's server
				and authorize Belle to create the channels and roles for the
				hunt.
			</p>

			<h2>2. Share a folder for the sheets</h2>
			<p>
				Create a Google Drive folder for the hunt. In its sharing
				dialog, set <strong>General access</strong> to{' '}
				<strong>Anyone with the link</strong> and choose{' '}
				<strong>Viewer</strong>. The puzzle sheets inherit this setting.
				Google requires at least viewer access for anyone with the link
				to display a sheet in Belle's workspace. This also lets hunt
				staff see your work when you send a sheet link with a hint
				request.
			</p>
			<p>
				Give your solvers and Belle's account,{' '}
				<code>belle-714@belle-puzzles.iam.gserviceaccount.com</code>,
				the <strong>Editor</strong> role on the folder. Belle needs edit
				access to create puzzle sheets.
			</p>
			<GuideFigure
				src={driveUrl}
				width={496}
				height={393}
				alt="Google Drive's folder sharing dialog with Copy link highlighted"
			>
				Choose <strong>Copy link</strong> for the next step. The example
				shows Editor under General access; Viewer is enough for link
				sharing.
			</GuideFigure>

			<h2>3. Create the hunt in Discord</h2>
			<p>
				In the new server, run <code>/create</code>. Enter the hunt name
				in <code>name</code> and paste the Drive link into{' '}
				<code>folder_link</code>. When Belle confirms creation, the
				server will have a puzzle index, log channels, and a private{' '}
				<code>#belle-bot-admin</code> channel.
			</p>

			<h2>4. Add the first round and puzzle</h2>
			<p>
				In a general channel, run <code>/add_round</code> with a name
				and URL. Leave <code>parent_round</code> empty for the first
				top-level round. Belle creates its category and round index.
			</p>
			<GuideFigure
				src={addRoundUrl}
				width={823}
				height={41}
				alt="Discord's add_round command with name, URL, and optional parent_round fields"
			>
				When adding a nested round later, select its parent's index
				channel in <code>parent_round</code>.
			</GuideFigure>
			<p>
				Run <code>/add_puzzle</code> in the round's index channel with
				the puzzle name and URL. Belle creates its channel and sheet.
			</p>
			<GuideFigure
				src={addPuzzleUrl}
				width={799}
				height={44}
				alt="Discord's add_puzzle command with a puzzle name, URL, and parent round"
			>
				To add a puzzle from another channel, specify the parent round
				explicitly.
			</GuideFigure>
			<p>
				You can also{' '}
				<Link to="/servers">open the hunt on the website</Link> and
				choose <strong>Add top-level round</strong> (under{' '}
				<strong>Hunt options</strong> on a narrow screen). Open the
				round's menu and choose <strong>Manage round</strong>, then{' '}
				<strong>Puzzle</strong>.
			</p>
			<p>
				Once the first puzzle appears, send your teammates to the{' '}
				<Link to="/about">guide to solving with Belle</Link>.
			</p>
		</main>
	);
}

<script lang="ts">
	// The analysis board: a position worth going over, and every move tried from it, kept as a tree.
	// It opens on a finished game, the game's moves as the main line (/analysis?game=<id>), or on an
	// empty board (/analysis?size=13). The tree can be downloaded as an SGF file, and a file opened in
	// its place, by the button or by dropping it on the page. What the analysis is and does is
	// AnalysisBoard's (#lib/analysis/analysisBoard.svelte.ts); this page draws it, and does what
	// needs the browser: the address, files, asking first, and keys.
	//
	// Above, a bar of what's being gone over: the way back to the game, who played it and how it
	// ended, and the SGF. The board, with the shares as a tall bar beside it. Then the move shown in
	// big type, in words and numbers, and the moves as a tree, the control: it runs down, and the
	// keys follow it, named in a quiet line until they've been used once. On a phone, where there
	// are no keys, it runs across, under back and forward; holding one goes to the start or the
	// end. Then Pass and Delete from here (the Delete key too), and a note on the position.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import SizeSlider from '#lib/SizeSlider.svelte';
	import TreeView from '#lib/analysis/TreeView.svelte';
	import Stone from '#lib/Stone.svelte';
	import { AnalysisBoard } from '#lib/analysis/analysisBoard.svelte.ts';
	import { SgfError, readResult, type GameInfo } from '#lib/analysis/sgf.ts';
	import { moveNumber, onMainLine, type TreeNode } from '#lib/analysis/tree.ts';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { komiForSize, radiusForSize, sizeAsked } from '#lib/board/sizes.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import type { Point, Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import type { GameRecord } from '#lib/live/wire.ts';
	import { SIDE_NAME, ending, percent, rating } from '#lib/words.ts';

	/** Kept in the browser once the keys have been used, so the line naming them stays away. */
	const KEYS_USED = 'vo-analysis-keys-used';
	/** How long back or forward is held to go to the start or the end. */
	const HOLD_MS = 500;

	let rules: Rules;
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	let board = $state.raw<AnalysisBoard | null>(null);
	/** The size of an empty board, which can change until a move is played on it. */
	let size = $state(9);
	let failed = $state('');
	/** What came of opening a file, when it wasn't all opened. */
	let opening = $state('');
	let filePicker = $state<HTMLInputElement>();
	let notice = $state.raw<{ text: string } | null>(null);
	const look = siteLook();
	/** A phone, or a window as narrow: the tree runs across, with back and forward. */
	const narrow = new MediaQuery('(width < 50rem)');
	/** Whether the keys have been used here, once: until then a line names them. */
	let keysUsed = $state(true);
	/** Back or forward, pressed: held long enough, it goes to the start or the end. */
	let holding: ReturnType<typeof setTimeout> | undefined;
	/** Whether back or forward was held, so letting go of it doesn't step as well. */
	let held = false;

	const current = $derived(board?.current ?? null);
	const model = $derived(board && current && boardModel(board.boardAt(current)));
	const scene = $derived(model && boardScene(model));
	const over = $derived(board?.over ?? false);
	const aimed = $derived((model && aiming?.drawnOn(model)) ?? null);
	const aim = $derived(aimed?.drawing ?? null);

	onMount(() => {
		keysUsed = localStorage.getItem(KEYS_USED) !== null;
		open();
		addEventListener('keydown', onkey);
		return () => {
			removeEventListener('keydown', onkey);
		};
	});

	/** Loads the rules, then the game or the empty board the address asks for. */
	async function open(): Promise<void> {
		try {
			rules = await loadRules();
		} catch (e) {
			failed = `Couldn't load the rules: ${e instanceof Error ? e.message : e}.`;
			return;
		}
		aiming = new Aiming(rules);
		const asked = new URLSearchParams(location.search);
		const id = asked.get('game');
		if (id === null) {
			size = sizeAsked(asked);
			board = AnalysisBoard.empty(rules, radiusForSize(size), komiForSize(size));
			return;
		}
		try {
			// A game's id is a number; anything else is a mistyped link.
			if (!/^\d+$/.test(id)) throw new Error("There's no such game.");
			const record = await call<GameRecord>('GET', `/games/${id}`);
			board = AnalysisBoard.ofGame(rules, id, record);
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
		}
	}

	/** An empty board of another size, while nothing has been played on this one. */
	function resize(): void {
		const comment = board?.tree.root.comment;
		const resized = AnalysisBoard.empty(rules, radiusForSize(size), komiForSize(size));
		if (comment) resized.comment(comment);
		board = resized;
		opening = '';
		goto(`?size=${size}`, { replace: true, shallow: true });
	}

	/** Opens an SGF file in place of the board, after asking, if that would lose moves or comments. */
	async function openFile(chosen: File): Promise<void> {
		if (board?.changed && !confirm(`Open ${chosen.name} in place of the moves and comments here?`)) return;
		try {
			const opened = AnalysisBoard.ofFile(rules, chosen.name, await chosen.text());
			board = opened.board;
			opening = opened.problems.length ? `Not all of ${chosen.name} opened. ${opened.problems.join(' ')}` : '';
		} catch (e) {
			if (!(e instanceof SgfError)) throw e;
			opening = `Couldn't open ${chosen.name}: ${e.message}.`;
			return;
		}
		// The address no longer says what's on the board: a game, or a size.
		goto('/analysis', { replace: true, shallow: true });
	}

	function onpick(event: Event & { currentTarget: HTMLInputElement }): void {
		const chosen = event.currentTarget.files?.[0];
		// Cleared, so picking the same file again opens it again.
		event.currentTarget.value = '';
		if (chosen) openFile(chosen);
	}

	/** Lets a file be dropped on the page, rather than the browser leaving the page for it. */
	function ondragover(event: DragEvent): void {
		if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
	}

	/** Opens a file dropped on the page. Anything else dropped, such as words into the comment, goes where it would. */
	function ondrop(event: DragEvent): void {
		const chosen = event.dataTransfer?.files[0];
		if (!chosen) return;
		event.preventDefault();
		if (board) openFile(chosen);
	}

	/** Downloads the tree as an SGF file. */
	function download(): void {
		if (!board) return;
		const { name, text } = board.sgf();
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/x-go-sgf' }));
		link.download = name;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href));
	}

	function onaim(at: Point | null): void {
		if (model && !over) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (!model || over) return;
		aiming?.play(
			model,
			at,
			(aim) => board?.play({ kind: 'place', x: aim.at.x, y: aim.at.y }, aim.step),
			(why) => (notice = { text: why })
		);
	}

	/** Deletes the move shown, and everything after it, from the tree, asking first if there's more after it. */
	function deleteFromHere(): void {
		if (!board?.canDelete) return;
		const after = board.after;
		// A setup or a note is a position rather than a move.
		const what = board.current.action?.kind === 'move' ? 'move' : 'position';
		if (after && !confirm(`Delete this ${what} and the ${after === 1 ? 'one' : after} after it?`)) return;
		board.deleteFromHere();
	}

	function onkey(event: KeyboardEvent): void {
		// Keys typed into the comment are words, not moves.
		if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
		if (!board) return;
		// They follow the tree as it runs down: up and down its moves, across its lines.
		const steps: Record<string, () => void> = {
			ArrowUp: () => board?.back(),
			ArrowDown: () => board?.on(),
			ArrowLeft: () => board?.beside(-1),
			ArrowRight: () => board?.beside(1),
			Home: () => board?.toStart(),
			End: () => board?.toEnd(),
			PageUp: () => board?.walk(-10),
			PageDown: () => board?.walk(10),
			// A Mac's delete key is Backspace.
			Delete: deleteFromHere,
			Backspace: deleteFromHere
		};
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		step();
		if (!keysUsed) {
			keysUsed = true;
			localStorage.setItem(KEYS_USED, '1');
		}
	}

	/** Back or forward pressed: held long enough, it goes to the start or the end. */
	function hold(forward: boolean): void {
		held = false;
		holding = setTimeout(() => {
			held = true;
			if (forward) board?.toEnd();
			else board?.toStart();
		}, HOLD_MS);
	}

	function letGo(): void {
		clearTimeout(holding);
	}

	/** Back or forward clicked, by a press or the keyboard: a step, unless it was held. */
	function step(forward: boolean): void {
		if (held) {
			held = false;
			return;
		}
		if (forward) board?.on();
		else board?.back();
	}

	/** The node shown, as the heading names it: the move, or where on its line a setup or note is. */
	function title(node: TreeNode): string {
		const { action } = node;
		if (!action) return 'The start';
		const number = moveNumber(node);
		const tried = onMainLine(node) ? '' : ', tried';
		if (action.kind === 'move') return `Move ${number}${tried}`;
		return `${number ? `After move ${number}` : 'The start'}${tried}`;
	}

	/** What was done to make the node shown, in words, if anything was. */
	function done(node: TreeNode): string {
		const { action } = node;
		if (!action) return '';
		if (action.kind === 'move') return `${SIDE_NAME[action.move.color]} ${action.move.kind === 'pass' ? 'passed' : 'played'}.`;
		return action.kind === 'setup' ? 'The board set up.' : 'A note.';
	}

	/** How many moves, and lines tried, in words. */
	function counted(board: AnalysisBoard): string {
		const moves = board.mainLineMoves;
		// Nothing to count yet on an empty board.
		if (board.untouched) return '';
		const main = board.origin.kind === 'game' ? `${moves} in the game` : `${moves} on the main line`;
		const lines = board.linesTried;
		return lines ? `${main} · ${lines} ${lines === 1 ? 'line' : 'lines'} tried` : main;
	}

	/** Who played the game in a file, and how it ended, in words: as much as the file says. */
	function aboutFile({ black, white, result }: GameInfo): string {
		const players = black || white ? `${black ?? 'Unnamed'} (Black) vs ${white ?? 'Unnamed'} (White)` : '';
		const ended = result && readResult(result);
		const said = ended ? ending(ended, { B: black ?? 'Black', W: white ?? 'White' }) : result && `Result: ${result}`;
		return [players, said].filter(Boolean).join(' · ');
	}
</script>

<svelte:head>
	<title>{board?.origin.kind === 'game' ? 'Review' : 'Analysis'} · Vo</title>
</svelte:head>

<svelte:window {ondragover} {ondrop} />

<!-- Download and Open: in the bar above on a wide screen, and last on a phone. -->
{#snippet files()}
	<button class="link" onclick={download}>Download SGF</button>
	<button class="link" onclick={() => filePicker?.click()}>Open SGF…</button>
{/snippet}

<input bind:this={filePicker} type="file" accept=".sgf" hidden onchange={onpick} />

{#if failed}
	<p role="alert">{failed}</p>
{:else if !board || !current || !model || !scene}
	<p>Loading…</p>
{:else}
	{@const { position, analysis } = model}
	{@const origin = board.origin}
	<h1 class="visually-hidden">{origin.kind === 'game' ? 'Review' : 'Analysis'}</h1>
	<div class="analysis">
		<div class="context">
			<div class="about">
				{#if origin.kind === 'game'}
					{@const { record } = origin}
					<a class="button back" href="/game/{origin.id}">← The game</a>
					<p class="players">
						{#each ['B', 'W'] as const as side, i (side)}
							{@const player = side === 'B' ? record.black : record.white}
							{@const sideRating = record.ratings && (side === 'B' ? record.ratings.black : record.ratings.white)}
							{#if i}<span class="quiet">vs</span>{/if}
							<span class="player">
								<Stone {side} />
								<strong><Name {player} link /></strong>
								{#if sideRating}<span class="quiet">{rating(sideRating.before)}</span>{/if}
							</span>
						{/each}
						<span class="quiet meta">Size {record.size} · {ending(record.result, { B: record.black.name, W: record.white.name })}</span>
					</p>
				{:else if origin.kind === 'file'}
					{@const about = aboutFile(origin.info)}
					<p><strong>{origin.name}</strong>{#if about}&nbsp;<span class="quiet">· {about}</span>{/if}</p>
				{:else}
					<p><strong>An empty board</strong> <span class="quiet">· Size {size}</span></p>
				{/if}
			</div>
			<p class="files wide">
				<span class="quiet">Not saved</span>
				{@render files()}
			</p>
		</div>

		<div class="play">
			<div class="board-room">
				<BoardView
					{scene}
					look={look.current}
					{aim}
					{notice}
					turn={over ? null : position.toMove}
					onaim={over ? undefined : onaim}
					onplay={over ? undefined : onplay}
				/>
			</div>
			<Balance
				score={analysis.score}
				aimed={aimed?.board.analysis.score ?? null}
				komi={position.komi}
				bottom="B"
				look={look.current}
			/>
		</div>

		<div class="panel">
			<div class="heading">
				<div class="steps">
					{#each [false, true] as forward (forward)}
						<button
							aria-label={forward ? 'On a move' : 'Back a move'}
							onpointerdown={() => hold(forward)}
							onpointerup={letGo}
							onpointerleave={letGo}
							onpointercancel={letGo}
							onclick={() => step(forward)}
							oncontextmenu={(event) => event.preventDefault()}>{forward ? '›' : '‹'}</button
						>
					{/each}
				</div>
				<h2>{title(current)}</h2>
			</div>

			<p class="words">
				{done(current)}
				{#if over}
					{ending({ endedBy: 'passes', winner: analysis.winner, margin: analysis.margin }, SIDE_NAME)}.
				{:else}
					{SIDE_NAME[position.toMove]} to play.
				{/if}
				<!-- The dot stays with the share before it when the line wraps. -->
				Black {percent(analysis.score.B)}&nbsp;· White {percent(analysis.score.W)} + {percent(position.komi)} komi.
			</p>

			{#if origin.kind === 'empty' && board.untouched}
				<div class="size">
					<SizeSlider bind:size onchange={resize} />
				</div>
			{/if}

			<section class="moves" aria-labelledby="moves">
				<header>
					<h3 id="moves">Moves</h3>
					<span class="quiet">{counted(board)}</span>
				</header>
				{#if !keysUsed}
					<p class="keys quiet">↑ ↓ moves · ← → lines · Home / End to the start / end · Delete from here</p>
				{/if}
				<TreeView
					root={board.tree.root}
					{current}
					shape={board.shape}
					commented={board.commented}
					across={narrow.current}
					onselect={(node) => board?.show(node)}
				/>
			</section>

			<div class="actions">
				<button onclick={() => board?.play({ kind: 'pass' })} disabled={over}>Pass</button>
				<button onclick={deleteFromHere} disabled={!board.canDelete}>Delete from here</button>
			</div>

			<label class="note">
				A note on this position
				<!-- A box of its own for each position, so the one shown always holds that position's words. -->
				{#key current}
					<textarea value={current.comment} oninput={(event) => board?.comment(event.currentTarget.value)} rows="3"
					></textarea>
				{/key}
			</label>
			{#if opening}<p role="status">{opening}</p>{/if}

			<p class="files narrow">{@render files()}</p>
		</div>
	</div>
{/if}

<style>
	/* On a phone, one column: what's gone over, the board, then the panel. */
	.analysis {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	/* ---- The bar above: what's gone over, and its file ---- */

	.context {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.back {
		min-height: 2.25rem;
		padding-inline: 1rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.players {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
	}

	.player {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.players strong :global(a) {
		text-decoration: none;
	}

	.players strong :global(a:hover) {
		text-decoration: underline;
	}

	/* The game's size and how it ended, after the players on a wide screen; on a phone, on a line
	   of its own. */
	.meta::before {
		content: '· ' / '';
	}

	.files {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-3);
		font-size: 0.875rem;
	}

	.files.wide {
		display: none;
	}

	/* ---- The board, and the shares beside it ---- */

	.play {
		display: flex;
		gap: var(--space-3);
	}

	.board-room {
		flex: 1;
		min-width: 0;
		padding: var(--ring-room);
	}

	/* ---- The panel ---- */

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}

	.heading {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	h2 {
		margin: 0;
		font-size: clamp(2rem, 1.5rem + 1.5vw, 2.5rem);
		letter-spacing: -0.03em;
	}

	.steps {
		display: flex;
		gap: var(--space-2);
	}

	.steps button {
		width: 3rem;
		height: 3rem;
		padding: 0;
		font-size: 1.5rem;
		touch-action: manipulation;
		user-select: none;
	}

	.words {
		color: var(--ink-quiet);
	}

	.size {
		max-width: var(--text-width);
	}

	/* The moves, on a card of their own. */
	.moves {
		padding: var(--space-3);
		border: 1px solid var(--line);
		border-radius: 1rem;
		background: color-mix(in oklab, var(--field) 55%, var(--page));
	}

	.moves header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-1) var(--space-3);
	}

	h3 {
		margin: 0;
		font: 700 1.25rem/1.2 var(--display);
	}

	.moves header .quiet,
	.keys {
		font-size: 0.875rem;
	}

	.keys {
		margin-top: var(--space-1);
	}

	.moves :global(.tree) {
		margin-top: var(--space-2);
	}

	.note {
		display: grid;
		gap: var(--space-2);
		font-weight: 600;
	}

	textarea {
		width: 100%;
		padding: 0.6rem 0.85rem;
		border: 1px solid var(--line);
		border-radius: 0.75rem;
		background: var(--field);
		color: inherit;
		font: inherit;
		resize: vertical;
	}

	/* On a phone, the tree comes straight under the move, with no heading and no keys, and the words
	   after it. */
	@media (width < 50rem) {
		.meta {
			flex-basis: 100%;
		}

		.meta::before {
			content: none;
		}

		.moves {
			order: -1;
			padding: var(--space-2) 0;
		}

		.heading {
			order: -2;
		}

		.moves header,
		.keys {
			display: none;
		}

		.moves :global(.tree) {
			margin-top: 0;
		}
	}

	/* Wider: the bar across the top, the board as big as the screen is tall beside the panel, back
	   and forward gone for the keys, and the file in the bar. */
	@media (min-width: 50rem) {
		.analysis {
			/* The screen less the site's header, the bar, the page's margins and the room round the board. */
			--board: calc(100svh - var(--header-height) - 4.5rem - var(--space-4) - var(--space-5) - 2 * var(--ring-room));
			grid-template-columns: minmax(0, max-content) minmax(20rem, 1fr);
			grid-template-areas: 'context context' 'play panel';
			column-gap: var(--space-5);
		}

		.context {
			grid-area: context;
		}

		.play {
			grid-area: play;
			align-self: start;
		}

		.board-room {
			flex: 0 1 auto;
			width: calc(max(var(--board), 20rem) + 2 * var(--ring-room));
		}

		.panel {
			grid-area: panel;
		}

		.steps,
		.files.narrow {
			display: none;
		}

		.files.wide {
			display: flex;
		}
	}
</style>

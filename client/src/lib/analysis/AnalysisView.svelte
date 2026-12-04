<script lang="ts">
	// An analysis as a page shows it, alone or in a review: above, a bar of what's being gone over;
	// the board, with the shares as a tall bar beside it; then the move shown in big type, in words
	// and numbers (./words.ts), and the moves as a tree, the control: it runs down, and the keys
	// follow it, named in a quiet line until they've been used once. On a phone, where there are no
	// keys, it runs across, under back and forward (StepButtons). Then Pass and Delete from here (the
	// Delete key too), and a note on the position. What the analysis is and does is AnalysisBoard's
	// (./analysisBoard.svelte.ts); a page that shows one adds its bar, and anything else it has.
	//
	// In a review, a board that follows someone else's is only to look at: the board, the tree and
	// the keys take no presses, and there's no Pass, Delete or note to write, only the note to read.
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import Balance from '../board/Balance.svelte';
	import BoardView from '../board/BoardView.svelte';
	import type { Aiming } from '../board/aiming.svelte';
	import { boardModel, boardScene } from '../board/model';
	import type { Point } from '../board/rules';
	import { siteLook } from '../board/siteLook.svelte';
	import { SIDE_NAME, ending, percent } from '../words';
	import type { AnalysisBoard } from './analysisBoard.svelte';
	import StepButtons from './StepButtons.svelte';
	import TreeView from './TreeView.svelte';
	import { counted, deleteQuestion, done, title } from './words';

	let {
		board,
		aiming,
		bar,
		status,
		after,
		notice = null
	}: {
		board: AnalysisBoard;
		aiming: Aiming;
		/** What's being gone over, across the top. */
		bar: Snippet;
		/** Under the move's words: what else there is to say of it, such as who this board follows. */
		status?: Snippet;
		/** Last of all: who's here and the chat, or what came of opening a file. */
		after?: Snippet;
		/** Something to tell the player over the board, from the page. */
		notice?: { text: string } | null;
	} = $props();

	/** Kept in the browser once the keys have been used, so the line naming them stays away. */
	const KEYS_USED = 'vo-analysis-keys-used';

	const look = siteLook();
	/** A phone, or a window as narrow: the tree runs across, with back and forward. */
	const narrow = new MediaQuery('(width < 50rem)');
	/** Whether the keys have been used here, once: until then a line names them. */
	let keysUsed = $state(true);

	const current = $derived(board.current);
	const model = $derived(boardModel(board.boardAt(current)));
	const { position, analysis } = $derived(model);
	const scene = $derived(boardScene(model));
	const over = $derived(board.over);
	/** Whether the board takes no presses: the game's over at the move shown, or it follows someone else's. */
	const still = $derived(over || board.following);
	const aimed = $derived(aiming.drawnOn(model) ?? null);
	const aim = $derived(aimed?.drawing ?? null);
	/** The latest thing to tell the player over the board: the page's, or why a press on it played nothing. */
	let told = $state.raw<{ text: string } | null>(null);
	$effect(() => {
		if (notice) told = notice;
	});

	onMount(() => {
		keysUsed = localStorage.getItem(KEYS_USED) !== null;
		addEventListener('keydown', onkey);
		return () => removeEventListener('keydown', onkey);
	});

	function onaim(at: Point | null): void {
		if (!still) aiming.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (still) return;
		aiming.play(
			model,
			at,
			(aimed) => board.play({ kind: 'place', x: aimed.at.x, y: aimed.at.y }, aimed.step),
			(why) => (told = { text: why })
		);
	}

	/** Deletes the move shown, and everything after it, from the tree, asking first if there's more after it. */
	function deleteFromHere(): void {
		if (!board.canDelete) return;
		const question = deleteQuestion(board.current, board.after);
		if (question && !confirm(question)) return;
		board.deleteFromHere();
	}

	function onkey(event: KeyboardEvent): void {
		// Keys typed into the comment, or the chat, are words, not moves.
		if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement || board.following) return;
		// They follow the tree as it runs down: up and down its moves, across its lines.
		const steps: Record<string, () => void> = {
			ArrowUp: () => board.back(),
			ArrowDown: () => board.on(),
			ArrowLeft: () => board.beside(-1),
			ArrowRight: () => board.beside(1),
			Home: () => board.toStart(),
			End: () => board.toEnd(),
			PageUp: () => board.walk(-10),
			PageDown: () => board.walk(10),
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
</script>

<div class="analysis">
	<div class="context">{@render bar()}</div>

	<div class="play">
		<div class="board-room">
			<BoardView
				{scene}
				look={look.current}
				{aim}
				notice={told}
				turn={still ? null : position.toMove}
				onaim={still ? undefined : onaim}
				onplay={still ? undefined : onplay}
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
			{#if !board.following}
				<div class="steps">
					<StepButtons
						onstep={(forward) => (forward ? board.on() : board.back())}
						onheld={(forward) => (forward ? board.toEnd() : board.toStart())}
					/>
				</div>
			{/if}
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

		{@render status?.()}

		<section class="moves boxed" class:following={board.following} aria-labelledby="moves">
			<header>
				<h3 id="moves">Moves</h3>
				<span class="quiet">{counted(board)}</span>
			</header>
			{#if !keysUsed && !board.following}
				<p class="keys quiet">↑ ↓ moves · ← → lines · Home / End to the start / end · Delete from here</p>
			{/if}
			<TreeView
				root={board.tree.root}
				{current}
				across={narrow.current}
				onselect={(node) => board.show(node)}
			/>
		</section>

		{#if !board.following}
			<div class="actions">
				<button onclick={() => board.play({ kind: 'pass' })} disabled={over}>Pass</button>
				<button onclick={deleteFromHere} disabled={!board.canDelete}>Delete from here</button>
			</div>
		{/if}

		{#if !board.following}
			<label class="note">
				A note on this position
				<!-- A box of its own for each position, so the one shown always holds that position's words. -->
				{#key current}
					<textarea value={current.comment} oninput={(event) => board.comment(event.currentTarget.value)} rows="3"
					></textarea>
				{/key}
			</label>
		{:else if current.comment.trim()}
			<section class="note" aria-label="A note on this position">
				A note on this position
				<p class="said">{current.comment}</p>
			</section>
		{/if}

		{#if after}{@render after()}{/if}
	</div>
</div>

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

	.words {
		color: var(--ink-quiet);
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

	/* A tree that follows someone else's takes no presses, so it doesn't look as if it does. */
	.following :global(.move) {
		cursor: default;
	}

	.note {
		display: grid;
		gap: var(--space-2);
		font-weight: 600;
	}

	.note .said {
		font-weight: 400;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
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
	   and who's followed after it. */
	@media (width < 50rem) {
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

	/* Wider: the bar across the top, the board as big as the screen is tall beside the panel, and back
	   and forward gone for the keys. */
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

		.steps {
			display: none;
		}
	}
</style>

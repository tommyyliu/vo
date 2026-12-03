<script lang="ts">
	// The analysis board: a position worth going over, and every move tried from it, kept as a tree.
	// It opens on a finished game, the game's moves as the main line (/analysis?game=<id>), or on an
	// empty board (/analysis?size=13). The tree can be downloaded as an SGF file, and a file opened in
	// its place, by the button or by dropping it on the page. What the analysis is and does is
	// AnalysisBoard's (#lib/analysis/analysisBoard.svelte.ts); this page draws it, and does what
	// needs the browser: the address, files, asking first, and keys.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import TreeView from '#lib/analysis/TreeView.svelte';
	import { AnalysisBoard } from '#lib/analysis/analysisBoard.svelte.ts';
	import { SgfError, readResult, type GameInfo } from '#lib/analysis/sgf.ts';
	import { moveNumber, onMainLine, type TreeNode } from '#lib/analysis/tree.ts';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim } from '#lib/board/model.ts';
	import { pressed } from '#lib/board/play.ts';
	import type { Point, Rules } from '#lib/board/rules.ts';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import type { GameRecord } from '#lib/live/wire.ts';
	import { SIDE_NAME, ending, percent } from '#lib/words.ts';

	const SIZES = [9, 13, 19];

	let rules: Rules;
	let aimer: Aimer;
	let board = $state.raw<AnalysisBoard | null>(null);
	/** The size of an empty board, which can change until a move is played on it. */
	let size = $state(9);
	let failed = $state('');
	/** What came of opening a file, when it wasn't all opened. */
	let opening = $state('');
	let filePicker = $state<HTMLInputElement>();
	let aimed = $state.raw<Aim | null>(null);
	let notice = $state.raw<{ text: string } | null>(null);
	let look = $state.raw(defaultLook(false));

	const current = $derived(board?.current ?? null);
	const model = $derived(board && current && boardModel(board.boardAt(current)));
	const scene = $derived(model && boardScene(model));
	const over = $derived(board?.over ?? false);
	const aim = $derived.by(() => {
		if (!aimed || !model) return null;
		const after = aimer.after(aimed);
		return { after: boardScene(after), marks: aimMarks(aimed, model, after) };
	});

	// Whatever is aimed at was aimed on the board shown before.
	$effect(() => {
		void current;
		aimed = null;
	});

	onMount(() => {
		open();
		const stopFollowing = followSystemLook((systemLook) => (look = systemLook));
		addEventListener('keydown', onkey);
		return () => {
			stopFollowing();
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
		aimer = createAimer(rules);
		const asked = new URLSearchParams(location.search);
		const id = asked.get('game');
		if (id === null) {
			const sized = Number(asked.get('size'));
			size = SIZES.includes(sized) ? sized : 9;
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
		aimed = at && model && !over ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!board || !model || over) return;
		const press = pressed(aimer, model, at);
		if ('refusal' in press) {
			notice = { text: press.refusal };
			return;
		}
		board.play({ kind: 'place', x: press.aim.at.x, y: press.aim.at.y }, press.aim.step);
	}

	/** Takes the move shown, and everything after it, out of the tree, after asking if there's more after it. */
	function takeOut(): void {
		if (!board?.canTakeOut) return;
		if (board.current.children.length && !confirm('Take out this position and every position after it?')) return;
		board.takeOut();
	}

	function onkey(event: KeyboardEvent): void {
		// Keys typed into the comment are words, not moves.
		if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
		if (!board) return;
		const steps: Record<string, () => void> = {
			ArrowLeft: () => board?.back(),
			ArrowRight: () => board?.on(),
			ArrowUp: () => board?.beside(-1),
			ArrowDown: () => board?.beside(1),
			Home: () => board?.toStart(),
			End: () => board?.toEnd()
		};
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		step();
	}

	/** The node shown, in words: the move, or where on its line a setup or note is. */
	function whichNode(node: TreeNode): string {
		const { action } = node;
		if (!action) return 'The start';
		const number = moveNumber(node);
		const off = onMainLine(node) ? '' : ', a variation';
		if (action.kind === 'move') {
			const what = action.move.kind === 'pass' ? 'passed' : 'played';
			return `Move ${number}: ${SIDE_NAME[action.move.color]} ${what}${off}`;
		}
		const where = number ? `After move ${number}` : 'At the start';
		const what = action.kind === 'setup' ? 'the board set up' : 'a note';
		return `${where}: ${what}${off}`;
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

{#if failed}
	<p role="alert">{failed}</p>
{:else if !board || !current || !model || !scene}
	<p>Loading…</p>
{:else}
	{@const { position, analysis } = model}
	{@const origin = board.origin}
	<div class="game">
		<div class="game-board">
			<BoardView
				{scene}
				{look}
				{aim}
				{notice}
				turn={over ? null : position.toMove}
				onaim={over ? undefined : onaim}
				onplay={over ? undefined : onplay}
			/>
		</div>
		<div class="panel">
			{#if origin.kind === 'game'}
				{@const { record } = origin}
				<h1>Review</h1>
				<p>
					<Name player={record.black} link /> (Black) vs <Name player={record.white} link /> (White) · {ending(record.result, { B: record.black.name, W: record.white.name })}.
					<a href="/game/{origin.id}">The game</a>
				</p>
			{:else if origin.kind === 'file'}
				{@const about = aboutFile(origin.info)}
				<h1>Analysis</h1>
				<p>
					{#if about}{about}.{/if}
					From {origin.name}.
				</p>
			{:else}
				<h1>Analysis</h1>
				{#if board.untouched}
					<fieldset class="choices">
						<legend class="visually-hidden">Board size</legend>
						<div class="segments">
							{#each SIZES as choice (choice)}
								<label><input type="radio" bind:group={size} value={choice} onchange={resize} /> {choice}</label>
							{/each}
						</div>
					</fieldset>
				{/if}
			{/if}

			<p>
				<strong>{whichNode(current)}.</strong>
				{#if over}
					{ending({ endedBy: 'passes', winner: analysis.winner, margin: analysis.margin }, SIDE_NAME)}.
				{:else}
					{SIDE_NAME[position.toMove]} to play.
				{/if}
				Black {percent(analysis.score.B)} · White {percent(analysis.score.W)} + {percent(position.komi)} komi
			</p>

			<div class="steps">
				<button onclick={() => board?.toStart()} aria-label="To the start" title="To the start (Home)">«</button>
				<button onclick={() => board?.back()} aria-label="Back a move" title="Back a move (←)">‹</button>
				<button onclick={() => board?.on()} aria-label="On a move" title="On a move (→)">›</button>
				<button onclick={() => board?.toEnd()} aria-label="To the end of this line" title="To the end of this line (End)"
					>»</button
				>
			</div>

			<TreeView
				root={board.tree.root}
				{current}
				shape={board.shape}
				commented={board.commented}
				onselect={(node) => board?.show(node)}
			/>

			<div class="actions">
				<button onclick={() => board?.play({ kind: 'pass' })} disabled={over}>Pass</button>
				<button onclick={takeOut} disabled={!board.canTakeOut}>{current.action && current.action.kind !== 'move' ? 'Take out this position' : 'Take out this move'}</button>
			</div>

			<label class="field">
				<span class="visually-hidden">A comment on this position</span>
				<!-- A box of its own for each position, so the one shown always holds that position's words. -->
				{#key current}
					<textarea
						value={current.comment}
						oninput={(event) => board?.comment(event.currentTarget.value)}
						rows="3"
						placeholder="A comment on this position"
					></textarea>
				{/key}
			</label>

			<div class="actions">
				<button class="plain" onclick={download}>Download SGF</button>
				<button class="plain" onclick={() => filePicker?.click()}>Open SGF…</button>
				<input bind:this={filePicker} type="file" accept=".sgf" hidden onchange={onpick} />
			</div>
			{#if opening}<p role="status">{opening}</p>{/if}

			<p class="quiet">Not saved yet: this analysis lasts as long as this page.</p>
		</div>
	</div>
{/if}

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}

	.panel h1 {
		margin: 0;
		font-size: 2rem;
	}

	.panel p {
		margin: 0;
	}

	.steps {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-2);
	}

	.steps button {
		font-size: 1.25rem;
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

	.quiet {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}
</style>

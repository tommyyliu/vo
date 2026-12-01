<script lang="ts">
	// The analysis board: a position worth going over, and every move tried from it, kept as a tree.
	// It opens on a finished game, the game's moves as the main line (/analysis?game=<id>), or on an
	// empty board (/analysis?size=13). Moves played here go into the tree, each from the move shown;
	// the game's own moves can't be taken out. Nothing is saved yet: an analysis lasts as long as
	// its page.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import TreeView from '#lib/analysis/TreeView.svelte';
	import { MoveTree, endOfLine, moveNumber, onMainLine, sibling, type TreeNode } from '#lib/analysis/tree.ts';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim } from '#lib/board/model.ts';
	import { SIDE_NAME, percent, pressed } from '#lib/board/play.ts';
	import {
		emptyPosition,
		isStep,
		type Analysis,
		type Move,
		type Point,
		type Position,
		type Rules,
		type Step
	} from '#lib/board/rules.ts';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import type { GameRecord } from '#lib/live/wire.ts';

	/** A board in the tree: the start, or what a move made of the board before it. */
	type Board = Step | { readonly position: Position; readonly analysis: Analysis };
	type Node = TreeNode<Board>;

	const SIZES = [9, 13, 19];
	const PASS: Move = { kind: 'pass' };

	let rules: Rules;
	let aimer: Aimer;
	let tree = $state.raw<MoveTree<Board> | null>(null);
	let current = $state.raw<Node | null>(null);
	/** Changes whenever a move goes into the tree or is taken out: the tree itself isn't watched. */
	let shape = $state(0);
	/** The positions something is said about, for the tree to mark. */
	const commented = new SvelteSet<Node>();
	/** The game under review, if it's one. */
	let game = $state.raw<{ id: string; record: GameRecord } | null>(null);
	/** The game's own moves, which can't be taken out of its review. */
	let played = $state.raw<ReadonlySet<Node>>(new Set());
	/** The size of an empty board, which can change until a move is played on it. */
	let size = $state(9);
	let failed = $state('');
	let aimed = $state.raw<Aim | null>(null);
	let notice = $state.raw<{ text: string } | null>(null);
	let look = $state.raw(defaultLook(false));

	const model = $derived(current && boardModel(current.state));
	const scene = $derived(model && boardScene(model));
	/** Whether nothing has been played from the start yet. */
	const untouched = $derived.by(() => {
		void shape;
		return tree !== null && tree.root.children.length === 0;
	});
	/** Whether the board shown ended its game, so no move can follow it. */
	const over = $derived(current !== null && 'finished' in current.state && current.state.finished);
	const aim = $derived.by(() => {
		if (!aimed || !model) return null;
		const after = aimer.after(aimed);
		return { after: boardScene(after), marks: aimMarks(aimed, model, after) };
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
			start(radiusForSize(size), komiForSize(size), []);
			return;
		}
		try {
			// A game's id is a number; anything else is a mistyped link.
			if (!/^\d+$/.test(id)) throw new Error("There's no such game.");
			const record = await call<GameRecord>('GET', `/games/${id}`);
			game = { id, record };
			start(record.radius, record.komi, record.moves);
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
		}
	}

	/** Starts the tree on an empty board, with `moves` as its main line, and shows the last of them. */
	function start(radius: number, komi: number, moves: readonly Move[]): void {
		const position = emptyPosition(radius, komi);
		const next = new MoveTree<Board>({ position, analysis: rules.analyze(position) }, (board, move) => {
			const step = rules.play('after' in board ? board.after : board.position, move);
			return isStep(step) ? step : null;
		});
		let node = next.root;
		const along = new Set([node]);
		for (const move of moves) {
			const after = next.play(node, move);
			if (!after) {
				failed = "This game doesn't replay with the rules this page runs. Reloading may help.";
				return;
			}
			node = after;
			along.add(node);
		}
		played = along;
		tree = next;
		commented.clear();
		show(node);
		shape++;
	}

	/** An empty board of another size, while nothing has been played on this one. */
	function resize(): void {
		start(radiusForSize(size), komiForSize(size), []);
		goto(`?size=${size}`, { replace: true, shallow: true });
	}

	/** Shows a node's board, if there is such a node. */
	function show(node: Node | null | undefined): void {
		if (!node) return;
		current = node;
		aimed = null;
	}

	function onaim(at: Point | null): void {
		aimed = at && model && !over ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!model || !current || !tree || over) return;
		const press = pressed(aimer, model, at);
		if ('refusal' in press) {
			notice = { text: press.refusal };
			return;
		}
		play({ kind: 'place', x: press.aim.at.x, y: press.aim.at.y }, press.aim.step);
	}

	/** Plays `move` from the board shown; `made` is the board it makes, if the rules have played it already. */
	function play(move: Move, made?: Step): void {
		if (!current || !tree || over) return;
		const next = tree.play(current, move, made);
		if (!next) return;
		show(next);
		shape++;
	}

	/** Takes the move shown, and everything after it, out of the tree. */
	function takeOut(): void {
		if (!current || !tree || played.has(current)) return;
		if (current.children.length && !confirm('Take out this move and every move after it?')) return;
		show(tree.remove(current));
		shape++;
	}

	function onkey(event: KeyboardEvent): void {
		// Keys typed into the comment are words, not moves.
		if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
		if (!current || !tree) return;
		const to: Record<string, Node | null | undefined> = {
			ArrowLeft: current.parent,
			ArrowRight: current.children[0],
			ArrowUp: sibling(current, -1),
			ArrowDown: sibling(current, 1),
			Home: tree.root,
			End: endOfLine(current)
		};
		if (!(event.key in to)) return;
		event.preventDefault();
		show(to[event.key]);
	}

	function comment(event: Event & { currentTarget: HTMLTextAreaElement }): void {
		if (!current) return;
		current.comment = event.currentTarget.value;
		// Adding what's there already, or deleting what isn't, changes nothing, so the tree is redrawn
		// only when a mark comes or goes.
		if (current.comment.trim()) commented.add(current);
		else commented.delete(current);
	}

	/** The move shown, in words. */
	function whichMove(node: Node): string {
		const number = moveNumber(node);
		if (number === 0) return 'The start';
		const side = SIDE_NAME[number % 2 === 1 ? 'B' : 'W'];
		const what = node.move?.kind === 'pass' ? 'passed' : 'played';
		const off = onMainLine(node) ? '' : ', a variation';
		return `Move ${number}: ${side} ${what}${off}`;
	}

	/** How the game behind a review ended, in words. */
	function ending(record: GameRecord): string {
		const { endedBy, winner, margin } = record.result;
		const winnerName = winner ? record[winner === 'B' ? 'black' : 'white'].name : '';
		switch (endedBy) {
			case 'passes':
				return winner ? `${winnerName} won by ${percent(margin ?? 0)}` : 'A tie';
			case 'resignation':
				return `${winnerName} won by resignation`;
			case 'time':
				return `${winnerName} won on time`;
			case 'interrupted':
				return 'Interrupted by a restart';
			case 'aborted':
				return 'Called off';
		}
	}
</script>

<svelte:head>
	<title>{game ? 'Review' : 'Analysis'} · Vo</title>
</svelte:head>

{#if failed}
	<p role="alert">{failed}</p>
{:else if !tree || !current || !model || !scene}
	<p>Loading…</p>
{:else}
	{@const { position, analysis } = model}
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
			{#if game}
				{@const { record } = game}
				<h1>Review</h1>
				<p>
					<Name player={record.black} /> (Black) vs <Name player={record.white} /> (White) · {ending(record)}.
					<a href="/game/{game.id}">The game</a>
				</p>
			{:else}
				<h1>Analysis</h1>
				{#if untouched}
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
				<strong>{whichMove(current)}.</strong>
				{#if over}
					{analysis.winner ? `${SIDE_NAME[analysis.winner]} wins by ${percent(analysis.margin)}.` : 'A tie.'}
				{:else}
					{SIDE_NAME[position.toMove]} to play.
				{/if}
				Black {percent(analysis.score.B)} · White {percent(analysis.score.W)} + {percent(position.komi)} komi
			</p>

			<div class="steps">
				<button onclick={() => show(tree?.root)} aria-label="To the start" title="To the start (Home)">«</button>
				<button onclick={() => show(current?.parent)} aria-label="Back a move" title="Back a move (←)">‹</button>
				<button onclick={() => show(current?.children[0])} aria-label="On a move" title="On a move (→)">›</button>
				<button onclick={() => show(current && endOfLine(current))} aria-label="To the end of this line" title="To the end of this line (End)"
					>»</button
				>
			</div>

			<TreeView
				root={tree.root}
				{current}
				{shape}
				{commented}
				onselect={(node) => show(node as Node)}
			/>

			<div class="actions">
				<button onclick={() => play(PASS)} disabled={over}>Pass</button>
				<button onclick={takeOut} disabled={played.has(current)}>Take out this move</button>
			</div>

			<label class="field">
				<span class="visually-hidden">A comment on this position</span>
				<!-- A box of its own for each position, so the one shown always holds that position's words. -->
				{#key current}
					<textarea value={current.comment} oninput={comment} rows="3" placeholder="A comment on this position"></textarea>
				{/key}
			</label>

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

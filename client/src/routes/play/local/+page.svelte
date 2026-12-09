<script lang="ts">
	// Two people at one screen: a whole game in this browser, refereed by the rules running here.
	// What it is and how it's played is LocalGame's (#lib/local/localGame.svelte.ts); this page seats
	// it at the table (#lib/Table.svelte), as a game online is seated, and turns presses into moves.
	// Nothing reaches the server, and a refresh starts a new game. Two passes stop play to mark dead
	// stones: a press marks or unmarks the group under it, and one Accept, for both players at this
	// screen, ends the game scored without them.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { stoneAt } from '#lib/board/marking.ts';
	import { komiForSize, radiusForSize, sizeAsked } from '#lib/board/sizes.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import { shareToWin, type Color, type Point, type Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import { LocalGame } from '#lib/local/localGame.svelte.ts';
	import Seat from '#lib/Seat.svelte';
	import Table from '#lib/Table.svelte';
	import { SIDE_NAME, ending } from '#lib/words.ts';

	let rules: Rules;
	let game = $state.raw<LocalGame | null>(null);
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	let size = $state(9);
	let notice = $state.raw<{ text: string } | null>(null);
	let failed = $state('');
	const look = siteLook();

	/** The board without the stones marked dead, while marking or once over with some agreed. */
	const marked = $derived(game?.marked ?? null);
	/** The board the score is read from: without the stones marked dead, when some are. */
	const model = $derived(game && boardModel(marked?.board ?? game.board));
	const scene = $derived(marked ? marked.scene : model && boardScene(model));
	const marking = $derived(game?.marking ?? null);
	/** The move aimed at, as it would leave the board. */
	const aimDrawn = $derived(model && !marking ? aiming?.drawnOn(model) : null);
	/** Whether passing now would end the game: asked of the rules once, for the several places that say so. */
	const passEnds = $derived(game?.passEnds ?? false);

	onMount(start);

	async function start(): Promise<void> {
		failed = '';
		try {
			rules = await loadRules();
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
			return;
		}
		aiming = new Aiming(rules);
		newGame();
	}

	function newGame(): void {
		// The size the front page chose, from the link: ?size=13.
		size = sizeAsked(new URLSearchParams(location.search));
		game = new LocalGame(rules, radiusForSize(size), komiForSize(size), { markDead: true });
	}

	function onaim(at: Point | null): void {
		if (model) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (marking) {
			const stone = game ? stoneAt(game.board.position, at) : null;
			if (stone === null) notice = { text: 'Press a stone to mark its group.' };
			else game?.mark(stone);
			return;
		}
		if (model) aiming?.play(model, at, (aim) => game?.place(aim), (why) => (notice = { text: why }));
	}
</script>

<svelte:head>
	<title>Play on this device · Vo</title>
</svelte:head>

<h1 class="visually-hidden">Play on this device</h1>

{#if failed}
	<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
{:else if !game || !model || !scene}
	<p>Loading the rules…</p>
{:else}
	{@const { position, analysis } = model}
	{@const { finished, mayUndo } = game}
	{@const toMove = position.toMove}
	{@const other = toMove === 'B' ? 'W' : 'B'}
	{#snippet seat(side: Color)}
		<Seat
			{side}
			share={analysis.score[side]}
			aimed={aimDrawn?.board.analysis.score[side] ?? null}
			toWin={finished ? null : shareToWin(side, position.komi)}
			turn={!finished && !marking && side === toMove ? 'lit' : null}
			call="To play"
		/>
	{/snippet}
	<!-- Both players sit at this screen, so the board is seen as a record is: Black at the bottom. -->
	<Table about="Size {size} · On this device">
		{#snippet board()}
			<BoardView
				{scene}
				look={look.current}
				aim={aimDrawn?.drawing ?? null}
				{notice}
				turn={finished || marking ? null : toMove}
				onaim={finished || marking ? undefined : onaim}
				onplay={finished ? undefined : onplay}
			/>
		{/snippet}
		{#snippet balance()}
			<Balance
				score={analysis.score}
				aimed={aimDrawn?.board.analysis.score ?? null}
				komi={position.komi}
				bottom="B"
				look={look.current}
			/>
		{/snippet}
		{#snippet far()}{@render seat('W')}{/snippet}
		{#snippet news()}
			{#if finished}
				<p><strong>{ending({ endedBy: 'passes', winner: analysis.winner, margin: analysis.margin }, SIDE_NAME)}.</strong></p>
			{:else if marking}
				<Decision><p>Both passed. Tap groups that are dead, then accept. Disagree? Resume play.</p></Decision>
			{:else if passEnds}
				<Decision><p>{SIDE_NAME[other]} passed.</p></Decision>
			{/if}
		{/snippet}
		{#snippet near()}{@render seat('B')}{/snippet}
		{#snippet moves()}
			{#if finished}
				<button class="primary" onclick={newGame}>New game</button>
			{:else if marking}
				<button class="primary" onclick={() => game?.accept()}>Accept</button>
				<button onclick={() => game?.resume()}>Resume play</button>
			{:else}
				<button class:final={passEnds} onclick={() => game?.pass()}>{passEnds ? 'Pass and mark' : 'Pass'}</button>
				<button disabled={!mayUndo} onclick={() => game?.undo()}>Undo</button>
			{/if}
		{/snippet}
	</Table>
{/if}

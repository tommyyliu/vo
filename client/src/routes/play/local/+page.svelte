<script lang="ts">
	// Two people at one screen: a whole game in this browser, refereed by the rules running here.
	// What it is and how it's played is LocalGame's (#lib/local/localGame.svelte.ts); this page seats
	// it at the table (#lib/Table.svelte), as a game online is seated, and turns presses into moves.
	// Nothing reaches the server, and a refresh starts a new game.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import { shareToWin, type Color, type Point, type Rules } from '#lib/board/rules.ts';
	import { systemLook } from '#lib/board/systemLook.svelte.ts';
	import { LocalGame } from '#lib/local/localGame.svelte.ts';
	import Seat from '#lib/Seat.svelte';
	import Table from '#lib/Table.svelte';
	import { SIDE_NAME, ending } from '#lib/words.ts';

	const SIZES = [9, 13, 19];

	let rules: Rules;
	let game = $state.raw<LocalGame | null>(null);
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	let size = $state(9);
	let notice = $state.raw<{ text: string } | null>(null);
	let failed = $state('');
	const look = systemLook();

	const model = $derived(game && boardModel(game.board));
	const scene = $derived(model && boardScene(model));
	/** The move aimed at, as it would leave the board. */
	const aimDrawn = $derived(aiming?.aimed && model ? aiming.drawn(model, aiming.aimed) : null);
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
		// The size the front page chose, from the link: ?size=13. 9 when there's none.
		const asked = Number(new URLSearchParams(location.search).get('size'));
		size = SIZES.includes(asked) ? asked : 9;
		game = new LocalGame(rules, radiusForSize(size), komiForSize(size));
		aiming?.clear();
	}

	function onaim(at: Point | null): void {
		if (model && !game?.finished) aiming?.aimAt(model, at);
		else aiming?.clear();
	}

	function onplay(at: Point): void {
		if (!game || !model || !aiming || game.finished) return;
		const press = aiming.press(model, at);
		if ('refusal' in press) notice = { text: press.refusal };
		else game.place(press.aim);
		aiming.clear();
	}

	/** Passes, or takes back the last move: with the board changed, the aim is gone. */
	function pass(): void {
		game?.pass();
		aiming?.clear();
	}

	function undo(): void {
		game?.undo();
		aiming?.clear();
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
			turn={!finished && side === toMove ? 'lit' : null}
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
				turn={finished ? null : toMove}
				onaim={finished ? undefined : onaim}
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
			{:else if passEnds}
				<Decision><p>{SIDE_NAME[other]} passed. If {SIDE_NAME[toMove]} passes too, the game ends.</p></Decision>
			{/if}
		{/snippet}
		{#snippet near()}{@render seat('B')}{/snippet}
		{#snippet moves()}
			{#if finished}
				<button class="primary" onclick={newGame}>New game</button>
			{:else}
				<button class:final={passEnds} onclick={pass}>{passEnds ? 'Pass and end' : 'Pass'}</button>
				<button disabled={!mayUndo} onclick={undo}>Undo</button>
			{/if}
		{/snippet}
	</Table>
{/if}

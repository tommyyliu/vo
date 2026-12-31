<script lang="ts">
	// Two people at one screen: a whole game in this browser, refereed by the rules running here.
	// What it is and how it's played is LocalGame's (#lib/local/localGame.svelte.ts); this page seats
	// it at the table (#lib/Table.svelte), as a game online is seated, and turns presses into moves.
	// Nothing reaches the server, and a refresh starts a new game. Two passes stop play to mark dead
	// stones: a press marks or unmarks the group under it, and one Accept, for both players at this
	// screen, ends the game scored without them. Once it's over, the page is its record, as a game
	// online's is: its moves can be stepped through, by back and forward or the arrow keys, and Review
	// keeps it as a private review of the player's own, and goes there. Save SGF saves the game so far
	// as a file, to open on the analysis board or in another program.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import GameRecord from '#lib/GameRecord.svelte';
	import { goto } from '$app/navigation';
	import { saveFile } from '#lib/analysis/download.ts';
	import { saveAsReview } from '#lib/review/saveAsReview.ts';
	import Balance from '#lib/board/Balance.svelte';
	import { soundMove } from '#lib/board/sounds.ts';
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
	/** How many of a finished game's moves are shown, stepping through it: null for all of them. */
	let stepped = $state<number | null>(null);
	const look = siteLook();

	/** The board shown: as it stands, or once the game is over, after the moves stepped to. */
	const shown = $derived(game && (game.finished && stepped !== null ? game.boardAfter(stepped) : game.board));
	/** How many of a finished game's moves are shown. */
	const showing = $derived(stepped ?? game?.played.length ?? 0);
	/** The board without the stones marked dead, while marking or once over with some agreed: at the end, not stepped back. */
	const marked = $derived(stepped === null ? (game?.marked ?? null) : null);
	/** The board the score is read from: without the stones marked dead, when some are. */
	const model = $derived(shown && boardModel(marked?.board ?? shown));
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
		stepped = null;
		game = new LocalGame(rules, radiusForSize(size), komiForSize(size), { markDead: true, onMove: soundMove });
	}

	/** Saves the game so far as an SGF file, named for when, since a game here has no other name. */
	function saveSgf(): void {
		if (game) saveFile({ name: `vo-local-${stamp(new Date())}.sgf`, text: game.sgf() });
	}

	/** Shows the finished game after `moves` of its moves, as far as there are: all of them at the end. */
	function stepTo(moves: number): void {
		if (!game?.finished) return;
		const played = game.played.length;
		const kept = Math.max(0, Math.min(moves, played));
		stepped = kept === played ? null : kept;
	}

	let saving = $state(false);
	let saveFailed = $state('');

	/** Keeps the finished game as a review, and goes to it. */
	async function saveReview(): Promise<void> {
		const playing = game;
		if (!playing || saving) return;
		saving = true;
		saveFailed = '';
		try {
			const at = playing.played.map(() => 0);
			const review = await saveAsReview(() => ({ title: 'Game on one device', tree: playing.sgf(), at }));
			await goto(`/review/${review}`);
		} catch (e) {
			saveFailed = `Couldn't save it as a review: ${e instanceof Error ? e.message : e}`;
		} finally {
			saving = false;
		}
	}

	/** A time as this browser tells it, for a file's name: 2026-12-09-1430. */
	function stamp(time: Date): string {
		const two = (n: number) => String(n).padStart(2, '0');
		return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}-${two(time.getHours())}${two(time.getMinutes())}`;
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
	{@const { finished, mayUndo, result, played } = game}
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
				placement={model}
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
			{#if result}
				<GameRecord {showing} played={played.length} onstep={stepTo} />
				<p><strong>{ending(result, SIDE_NAME)}.</strong></p>
			{:else if marking}
				<Decision><p>Both passed.</p></Decision>
			{:else if passEnds}
				<Decision><p>{SIDE_NAME[other]} passed.</p></Decision>
			{/if}
		{/snippet}
		{#snippet near()}{@render seat('B')}{/snippet}
		{#snippet moves()}
			{#if finished}
				<button class="primary" disabled={saving} onclick={saveReview}>Review</button>
				<button onclick={newGame}>New game</button>
				<button class="plain save" onclick={saveSgf}>Save SGF</button>
				{#if saveFailed}<p role="alert" class="failed">{saveFailed}</p>{/if}
			{:else if marking}
				<button class="primary" onclick={() => game?.accept()}>Accept</button>
				<button onclick={() => game?.resume()}>Resume play</button>
			{:else}
				<button class:final={passEnds} onclick={() => game?.pass()}>{passEnds ? 'Pass and mark' : 'Pass'}</button>
				<button disabled={!mayUndo} onclick={() => game?.undo()}>Undo</button>
				<button class="plain save" onclick={saveSgf}>Save SGF</button>
			{/if}
		{/snippet}
	</Table>
{/if}

<style>
	/* Saving is set apart from the moves. */
	.save {
		margin-left: auto;
	}

	.failed {
		flex-basis: 100%;
		margin: 0;
	}
</style>

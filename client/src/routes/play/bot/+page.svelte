<script lang="ts">
	// A game against the bot, in this browser: the level, the size and the person's side from the
	// address (/play/bot?level=hard&size=13&side=W; Normal, 9 and drawn at random each game when it
	// names none). What the game is is BotGame's (#lib/local/botGame.svelte.ts); this page seats it at the
	// table (#lib/Table.svelte) as a game online is seated, the person at the bottom, and turns presses
	// into moves. The bot loads when the page opens and serves every game until the page goes. Once a
	// game's over, the page is its record, as a game online's is: its moves can be stepped through, by
	// back and forward or the arrow keys, and Review keeps it as a private review of the player's own,
	// and goes there, to go over it further.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import GameRecord from '#lib/GameRecord.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import { soundMove } from '#lib/board/sounds.ts';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { komiForSize, radiusForSize, sizeAsked } from '#lib/board/sizes.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import { shareToWin, type Color, type Point, type Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import { Bot } from '#lib/bot/bot.ts';
	import { BUDGET, isLevel, LEVEL_NAME, type Level } from '#lib/bot/levels.ts';
	import type { Status } from '#lib/bot/wire.ts';
	import { BotGame, type Opponent } from '#lib/local/botGame.svelte.ts';
	import Seat from '#lib/Seat.svelte';
	import Table from '#lib/Table.svelte';
	import { saveAsReview } from '#lib/review/saveAsReview.ts';
	import { ending } from '#lib/words.ts';

	let rules: Rules;
	/** The bot, made again only when it fails to load. */
	let bot: Bot | null = null;
	let status = $state.raw<Status>({ phase: 'loading', loaded: 0, total: null });
	let game = $state.raw<BotGame | null>(null);
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	let size = $state(9);
	let level = $state<Level>('normal');
	let notice = $state.raw<{ text: string } | null>(null);
	let failed = $state('');
	/** How many of a finished game's moves are shown, stepping through it: null for all of them. */
	let stepped = $state<number | null>(null);
	const look = siteLook();

	/** The bot as a game asks it: whichever bot the page has now. */
	const opponent: Opponent = {
		move: (position, budget, signal) => (bot ? bot.move(position, budget, signal) : Promise.reject(new Error('the bot is gone')))
	};

	/** The board shown: as it stands, or once the game is over, after the moves stepped to. */
	const shown = $derived(game && (game.result && stepped !== null ? game.boardAfter(stepped) : game.board));
	/** How many of a finished game's moves are shown. */
	const showing = $derived(stepped ?? game?.movesPlayed ?? 0);
	const model = $derived(shown && boardModel(shown));
	const scene = $derived(model && boardScene(model));
	/** The move aimed at, as it would leave the board: only on the person's move. */
	const aimDrawn = $derived(game?.personToMove && model ? aiming?.drawnOn(model) : null);
	/**
	 * What the bot's seat says it's doing: how loading goes, then whether it's thinking. The download
	 * goes in tens, since the line is read out as it changes; before it starts, and once it's done
	 * while the bot is made ready, it's just loading.
	 */
	const botDoing = $derived.by(() => {
		if (status.phase === 'loading') {
			const { loaded, total } = status;
			return total && loaded < total ? `Loading ${10 * Math.floor((10 * loaded) / total)}%` : 'Loading…';
		}
		return game?.thinking ? 'Thinking…' : '';
	});
	/** Why the bot can't play, in words for the player: why exactly is in the console. */
	const stuck = $derived(status.phase === 'failed' ? "The bot couldn't load." : game?.trouble ? "The bot couldn't move." : null);

	onMount(() => {
		// The bot's files first, the largest by far, so they load while the rules do.
		startBot();
		start();
		return () => {
			game?.close();
			bot?.close();
		};
	});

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
		const asked = new URLSearchParams(location.search);
		const askedLevel = asked.get('level') ?? '';
		const askedSide = asked.get('side');
		size = sizeAsked(asked);
		level = isLevel(askedLevel) ? askedLevel : 'normal';
		game?.close();
		stepped = null;
		const person: Color = askedSide === 'B' || askedSide === 'W' ? askedSide : Math.random() < 0.5 ? 'B' : 'W';
		game = new BotGame(rules, radiusForSize(size), komiForSize(size), person, opponent, BUDGET[level], soundMove);
	}

	/** Makes the bot, which starts loading at once, in place of any there was. */
	function startBot(): void {
		bot?.close();
		status = { phase: 'loading', loaded: 0, total: null };
		bot = new Bot((told) => (status = told));
	}

	/** Asks the bot again: a new one, if this one couldn't load. */
	function tryAgain(): void {
		if (status.phase === 'failed') startBot();
		game?.tryAgain();
	}

	function onaim(at: Point | null): void {
		if (model && game?.personToMove) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (model && game?.personToMove) aiming?.play(model, at, (aim) => game?.place(aim), (why) => (notice = { text: why }));
	}

	function resign(): void {
		if (confirm('Resign this game?')) game?.resign();
	}

	/** Shows the finished game after `moves` of its moves, as far as there are: all of them at the end. */
	function stepTo(moves: number): void {
		if (!game?.result) return;
		const played = game.movesPlayed;
		const kept = Math.max(0, Math.min(moves, played));
		stepped = kept === played ? null : kept;
	}

	let saving = $state(false);
	let saveFailed = $state('');

	/** Keeps the finished game as a review, the player named in it, and goes to it. */
	async function saveReview(): Promise<void> {
		const playing = game;
		if (!playing || saving) return;
		saving = true;
		saveFailed = '';
		try {
			const review = await saveAsReview((me) => {
				const names = playing.person === 'B' ? { B: me.name, W: 'The bot' } : { B: 'The bot', W: me.name };
				const at = Array.from({ length: playing.movesPlayed }, () => 0);
				return { title: `${names.B} vs ${names.W}`, tree: playing.sgf(names), at };
			});
			await goto(`/review/${review}`);
		} catch (e) {
			saveFailed = `Couldn't save it as a review: ${e instanceof Error ? e.message : e}`;
		} finally {
			saving = false;
		}
	}

</script>

<svelte:head>
	<title>Play the bot · Vo</title>
</svelte:head>

<h1 class="visually-hidden">Play the bot</h1>

{#if failed}
	<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
{:else if !game || !model || !scene}
	<p>Loading the rules…</p>
{:else}
	{@const { position, analysis } = model}
	{@const { person, bot: botSide, result, personToMove, passEnds, mayUndo, movesPlayed } = game}
	{@const names = person === 'B' ? { B: 'You', W: 'The bot' } : { B: 'The bot', W: 'You' }}
	{#snippet seat(side: Color)}
		{@const mine = side === person}
		{@const onTurn = !result && side === position.toMove}
		<Seat
			{side}
			name={mine ? 'You' : `${LEVEL_NAME[level]} bot`}
			share={analysis.score[side]}
			aimed={aimDrawn?.board.analysis.score[side] ?? null}
			toWin={result ? null : shareToWin(side, position.komi)}
			turn={onTurn ? (mine ? 'lit' : 'outlined') : null}
			call={mine ? 'Your move' : null}
			doing={mine ? null : botDoing}
		/>
	{/snippet}
	<Table about="Size {size} · Against the bot">
		{#snippet board()}
			<BoardView
				{scene}
				placement={model}
				look={look.current}
				aim={aimDrawn?.drawing ?? null}
				{notice}
				turn={result ? null : position.toMove}
				ring={personToMove ? 'yours' : null}
				onaim={personToMove ? onaim : undefined}
				onplay={personToMove ? onplay : undefined}
			/>
		{/snippet}
		{#snippet balance()}
			<Balance
				score={analysis.score}
				aimed={aimDrawn?.board.analysis.score ?? null}
				komi={position.komi}
				bottom={person}
				look={look.current}
			/>
		{/snippet}
		{#snippet far()}{@render seat(botSide)}{/snippet}
		{#snippet news()}
			{#if result}
				<GameRecord {showing} played={movesPlayed} onstep={stepTo} />
				<p><strong>{ending(result, names)}.</strong></p>
			{:else if stuck}
				<Decision>
					<p>{stuck}</p>
					<div class="actions"><button onclick={tryAgain}>Try again</button></div>
				</Decision>
			{:else if passEnds && personToMove}
				<Decision><p>The bot passed.</p></Decision>
			{/if}
		{/snippet}
		{#snippet near()}{@render seat(person)}{/snippet}
		{#snippet moves()}
			{#if result}
				<button class="primary" disabled={saving} onclick={saveReview}>Review</button>
				<button onclick={newGame}>New game</button>
				{#if saveFailed}<p role="alert" class="failed">{saveFailed}</p>{/if}
			{:else}
				<!-- Always all three, so nothing moves as the moves go back and forth. -->
				<button class:final={passEnds} disabled={!personToMove} onclick={() => game?.pass()}>{passEnds ? 'Pass and end' : 'Pass'}</button>
				<button disabled={!mayUndo} onclick={() => game?.undo()}>Undo</button>
				<button class="plain resign" onclick={resign}>Resign</button>
			{/if}
		{/snippet}
	</Table>
{/if}

<style>
	/* Resigning, set apart from the moves. */
	.resign {
		margin-left: auto;
	}

	.failed {
		flex-basis: 100%;
		margin: 0;
	}
</style>

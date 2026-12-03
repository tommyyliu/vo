<script lang="ts">
	// A game against the bot, in this browser: the level and the size from the address
	// (/play/bot?level=hard&size=13, Normal and 9 when it names none), the sides drawn at random each
	// game. What the game is is BotGame's (#lib/local/botGame.svelte.ts); this page seats it at the
	// table (#lib/Table.svelte) as a game online is seated, the person at the bottom, and turns presses
	// into moves. The bot loads when the page opens and serves every game until the page goes.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import { shareToWin, type Color, type Point, type Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import { Bot } from '#lib/bot/bot.ts';
	import { isLevel, LEVEL_NAME, LEVELS, type Level } from '#lib/bot/levels.ts';
	import type { Status } from '#lib/bot/wire.ts';
	import { BotGame, type Opponent } from '#lib/local/botGame.svelte.ts';
	import Seat from '#lib/Seat.svelte';
	import Table from '#lib/Table.svelte';
	import { ending } from '#lib/words.ts';

	const SIZES = [9, 13, 19];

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
	const look = siteLook();

	/** The bot as a game asks it: whichever bot the page has now. */
	const opponent: Opponent = {
		move: (position, budget, signal) => (bot ? bot.move(position, budget, signal) : Promise.reject(new Error('the bot is gone')))
	};

	const model = $derived(game && boardModel(game.board));
	const scene = $derived(model && boardScene(model));
	/** The move aimed at, as it would leave the board: only on the person's move. */
	const aimDrawn = $derived(game?.personToMove && aiming?.aimed && model ? aiming.drawn(model, aiming.aimed) : null);
	/**
	 * What the bot's seat says: how loading goes, then whether it's thinking. Loading goes in tens: the
	 * line is read out as it changes.
	 */
	const botCall = $derived.by(() => {
		if (status.phase === 'loading') return status.total ? `Loading ${10 * Math.floor((10 * status.loaded) / status.total)}%` : 'Loading…';
		return game?.thinking ? 'Thinking…' : '';
	});
	/** Why the bot can't play: it couldn't load, or couldn't make its move. */
	const stuck = $derived(
		status.phase === 'failed' ? `Couldn't load the bot: ${status.message}.` : game?.trouble ? `The bot couldn't move: ${game.trouble}.` : null
	);

	// An aim was worked out on the board as it was: once the bot has moved, it's gone.
	$effect(() => {
		void game?.board;
		aiming?.clear();
	});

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
		const askedSize = Number(asked.get('size'));
		const askedLevel = asked.get('level') ?? '';
		size = SIZES.includes(askedSize) ? askedSize : 9;
		level = isLevel(askedLevel) ? askedLevel : 'normal';
		game?.close();
		const person: Color = Math.random() < 0.5 ? 'B' : 'W';
		game = new BotGame(rules, radiusForSize(size), komiForSize(size), person, opponent, LEVELS[level]);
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
		else aiming?.clear();
	}

	function onplay(at: Point): void {
		if (!game || !model || !aiming || !game.personToMove) return;
		const press = aiming.press(model, at);
		if ('refusal' in press) notice = { text: press.refusal };
		else game.place(press.aim);
		aiming.clear();
	}

	function resign(): void {
		if (confirm('Resign this game?')) game?.resign();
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
	{@const { person, bot: botSide, result, personToMove, passEnds, mayUndo } = game}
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
			call={mine ? (onTurn ? 'Your move' : '') : botCall}
		/>
	{/snippet}
	<Table about="Size {size} · Against the bot">
		{#snippet board()}
			<BoardView
				{scene}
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
				<button class="primary" onclick={newGame}>New game</button>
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
</style>

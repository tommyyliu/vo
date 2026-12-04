<script lang="ts">
	// A game between two people on different devices, refereed by the server, and open to anyone
	// with the link to watch and talk over. What the page and the server say to each other is
	// LiveGame's (#lib/live/liveGame.svelte.ts); this page seats it at the table (#lib/Table.svelte),
	// and turns presses into moves. A new game in the address, such as a rematch, gets a LiveGame of
	// its own.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import { shareToWin, type Color, type Point } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import GameChat from '#lib/live/GameChat.svelte';
	import GameNews from '#lib/live/GameNews.svelte';
	import { chime, primeChime } from '#lib/live/chime.ts';
	import { LiveGame } from '#lib/live/liveGame.svelte.ts';
	import { ensurePlayer, me } from '#lib/live/me.svelte.ts';
	import Seat from '#lib/Seat.svelte';
	import Table from '#lib/Table.svelte';
	import { ratingAt, seatResult } from '#lib/words.ts';

	const gameId = $derived(page.params.id ?? '');
	let game = $state.raw<LiveGame | null>(null);
	/** Why there's no game to show, when it's not the game's own doing: a mistyped link, or rules that didn't load. */
	let failed = $state.raw<{ text: string; reload: boolean } | null>(null);
	/** Made once the rules are loaded, and kept from one game to the next. */
	let aiming = $state.raw<Aiming | null>(null);
	/** This page's own clock, ticking while the game goes on. */
	let now = $state(performance.now());
	const look = siteLook();

	const stopped = $derived(failed ?? game?.stopped ?? null);
	const model = $derived(game?.board ? boardModel(game.board) : null);
	const scene = $derived(model && boardScene(model));
	const myMove = $derived(game?.myMove ?? false);
	/** Whether passing now would end the game: asked of the rules once, for the several places that say so. */
	const passEnds = $derived(game?.passEnds ?? false);
	/** The move drawn as aimed: the one sent and not yet answered, or else where this player is aiming. */
	const aimDrawn = $derived.by(() => {
		if (!model || !aiming) return null;
		if (game?.sent && game.sent !== 'pass') return aiming.drawn(model, game.sent);
		return myMove ? aiming.drawnOn(model) : null;
	});

	onMount(() => {
		// A browser plays a sound only after a press on the page: the first one readies the chime,
		// for a rematch or an undo asked for.
		addEventListener('pointerdown', primeChime);
		addEventListener('keydown', primeChime);
		return () => {
			removeEventListener('pointerdown', primeChime);
			removeEventListener('keydown', primeChime);
		};
	});

	// A LiveGame for each game the address names, closed when it names another or the page goes.
	$effect(() => {
		const id = gameId;
		failed = null;
		// A game's id is a number; anything else is a mistyped link.
		if (!/^\d+$/.test(id)) {
			failed = { text: "There's no such game.", reload: false };
			return;
		}
		let live: LiveGame | null = null;
		let left = false;
		loadRules().then(
			(rules) => {
				if (left) return;
				aiming ??= new Aiming(rules);
				live = new LiveGame(Number(id), rules, {
					rematchStarted: (rematch) => goto(`/game/${rematch}`),
					rematchAsked: chime,
					undoAsked: chime
				});
				game = live;
				live.connect();
			},
			(e) => (failed = { text: `Couldn't load the rules: ${e instanceof Error ? e.message : e}.`, reload: true })
		);
		return () => {
			left = true;
			live?.close();
			game = null;
		};
	});

	$effect(() => {
		if (!game?.players || game.result) return;
		const ticking = setInterval(() => (now = performance.now()), 100);
		return () => clearInterval(ticking);
	});

	/** `side`'s time left, as minutes and seconds, with tenths of a second in the last ten. */
	function clockOf(side: Color): string {
		const ms = game?.timeLeft(side, now) ?? 0;
		if (ms < 10_000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`;
		const seconds = Math.ceil(ms / 1000);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}

	/** `side`'s rating, in a rated game: before it, and once it's rated, after it and how it moved. */
	function ratingOf(side: Color): string | null {
		const rated = game?.ratingOf(side);
		return rated ? ratingAt(rated) : null;
	}

	/**
	 * How `side`'s seat shows whose move it is: lit for this page's player on their move, outlined for
	 * anyone else to play, and neither for the side waiting, or once the game is over.
	 */
	function turnOf(side: Color): 'lit' | 'outlined' | null {
		if (!game?.position || game.result || game.position.toMove !== side) return null;
		return myMove && game.players?.you === side ? 'lit' : 'outlined';
	}

	function onaim(at: Point | null): void {
		if (model && myMove) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (model && myMove) aiming?.play(model, at, (aim) => game?.place(aim), (why) => game?.tell(why));
	}

	/** Makes this browser a guest, so it has a name to talk under, and joins the game again as them. */
	async function joinChat(): Promise<void> {
		try {
			await ensurePlayer();
			game?.reconnect();
		} catch (e) {
			game?.tell(`Couldn't join the chat: ${e instanceof Error ? e.message : e}.`);
		}
	}

	function resign(): void {
		if (confirm('Resign this game?')) game?.resign();
	}
</script>

<svelte:head>
	<!-- So a player in another tab sees it's their move. -->
	<title>{myMove ? 'Your move · ' : ''}Game · Vo</title>
</svelte:head>

{#if stopped}
	<p>
		{stopped.text}
		{#if stopped.reload}<button onclick={() => location.reload()}>Reload</button>{/if}
	</p>
{:else if !game?.players || !model || !scene}
	<p>Loading the game…</p>
{:else}
	{@const { players, result, rematch } = game}
	{@const { position, analysis } = model}
	<!-- `game` again, for the snippets below: a snippet doesn't know `game` was checked to be there. -->
	{@const live = game}
	<!-- Across the table: this page's player nearest the bottom of the screen, the opponent at the top.
	     A page that's watching seats Black at the bottom. -->
	{@const nearSide = players.you ?? 'B'}
	{@const farSide = nearSide === 'B' ? 'W' : 'B'}
	{#snippet seat(side: Color)}
		<Seat
			{side}
			seated={{ player: players[side], you: players.you === side, rating: ratingOf(side), linked: !!result }}
			clock={clockOf(side)}
			result={result && seatResult(result, side)}
			share={analysis.score[side]}
			aimed={aimDrawn?.board.analysis.score[side] ?? null}
			toWin={result ? null : shareToWin(side, position.komi)}
			turn={turnOf(side)}
			call={players.you === side ? 'Your move' : null}
		/>
	{/snippet}
	<h1 class="visually-hidden">{players.B.name} vs {players.W.name}</h1>
	<Table about="Size {live.size} · {live.ratings ? 'Rated' : 'Casual'}">
		{#snippet board()}
			<BoardView
				{scene}
				look={look.current}
				aim={aimDrawn?.drawing ?? null}
				notice={live.notice}
				turn={result ? null : position.toMove}
				ring={myMove ? 'yours' : null}
				onaim={myMove ? onaim : undefined}
				onplay={myMove ? onplay : undefined}
			/>
		{/snippet}
		{#snippet balance()}
			<Balance
				score={analysis.score}
				aimed={aimDrawn?.board.analysis.score ?? null}
				komi={position.komi}
				bottom={nearSide}
				look={look.current}
			/>
		{/snippet}
		{#snippet far()}{@render seat(farSide)}{/snippet}
		{#snippet news()}<GameNews game={live} {now} {passEnds} />{/snippet}
		{#snippet talk()}
			<GameChat
				chat={live.chat}
				over={!!result}
				named={!!me.player}
				connected={live.connected}
				onsay={(text) => game?.say(text)}
				onjoin={joinChat}
			/>
		{/snippet}
		{#snippet near()}{@render seat(nearSide)}{/snippet}
		<!-- What this page's player can do, in one place: moves while the game goes on, and what's next
		     once it's over, Review first. A rematch asked of them takes the lead from it, in the news.
		     Play again searches for another game like this one, unless this one came from a link. -->
		{#snippet moves()}
			{#if result}
				{@const askedOfYou = !!players.you && rematch?.state === 'asked' && rematch.by !== players.you}
				<a class="button" class:primary={!askedOfYou} href="/analysis?game={gameId}">Review</a>
				{#if players.you}
					{#if !rematch}<button onclick={() => game?.askRematch()}>Rematch</button>{/if}
					{#if !live.byLink}
						<a class="button" href="/?size={live.size}&search={live.ratings ? 'rated' : 'casual'}">Play again</a>
					{/if}
				{/if}
			{:else if players.you}
				<!-- Always all three, so nothing moves as the moves go back and forth. -->
				<button class:final={passEnds} disabled={!myMove} onclick={() => game?.pass()}>{passEnds ? 'Pass and end' : 'Pass'}</button>
				<button disabled={!live.mayAskUndo} onclick={() => game?.askUndo()}>Undo</button>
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

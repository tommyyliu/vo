<script lang="ts">
	// A game between two people on different devices, refereed by the server, and open to anyone
	// with the link to watch and talk over. What the page and the server say to each other is
	// LiveGame's (#lib/live/liveGame.svelte.ts); this page draws it, and turns presses into moves.
	// A new game in the address, such as a rematch, gets a LiveGame of its own.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim } from '#lib/board/model.ts';
	import { pressed } from '#lib/board/play.ts';
	import type { Color, Point } from '#lib/board/rules.ts';
	import GameChat from '#lib/live/GameChat.svelte';
	import Name from '#lib/live/Name.svelte';
	import { chime, primeChime } from '#lib/live/chime.ts';
	import { LiveGame } from '#lib/live/liveGame.svelte.ts';
	import { ensurePlayer, me } from '#lib/live/me.svelte.ts';
	import type { GameRatings, GameResult, SideRating } from '#lib/live/wire.ts';
	import { SIDE_NAME, ending, percent, rating, ratingMoved } from '#lib/words.ts';

	const SIDES: readonly Color[] = ['B', 'W'];
	/** How long a player must be away before the page says they've left: a reload is no leaving. */
	const LEFT_AFTER_MS = 5000;

	const gameId = $derived(page.params.id ?? '');
	let game = $state.raw<LiveGame | null>(null);
	/** Why there's no game to show, when it's not the game's own doing: a mistyped link, or rules that didn't load. */
	let failed = $state.raw<{ text: string; reload: boolean } | null>(null);
	let aimer: Aimer;
	let aimed = $state.raw<Aim | null>(null);
	/** This page's own clock, ticking while the game goes on. */
	let now = $state(performance.now());
	let look = $state.raw(defaultLook(false));

	const stopped = $derived(failed ?? game?.stopped ?? null);
	const model = $derived(game?.board ? boardModel(game.board) : null);
	const scene = $derived(model && boardScene(model));
	const myMove = $derived(game?.myMove ?? false);
	// What's drawn as aimed: the move sent and not yet answered, or else where this player is aiming.
	const showing = $derived(game?.sent && game.sent !== 'pass' ? game.sent : myMove ? aimed : null);
	const aim = $derived.by(() => {
		if (!showing || !model) return null;
		const after = aimer.after(showing);
		return { after: boardScene(after), marks: aimMarks(showing, model, after) };
	});

	onMount(() => {
		const stopFollowing = followSystemLook((systemLook) => (look = systemLook));
		// A browser plays a sound only after a press on the page: the first one readies the chime,
		// for a rematch or an undo asked for.
		addEventListener('pointerdown', primeChime);
		addEventListener('keydown', primeChime);
		return () => {
			stopFollowing();
			removeEventListener('pointerdown', primeChime);
			removeEventListener('keydown', primeChime);
		};
	});

	// A LiveGame for each game the address names, closed when it names another or the page goes.
	$effect(() => {
		const id = gameId;
		failed = null;
		aimed = null;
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
				aimer ??= createAimer(rules);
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

	/** Time left as minutes and seconds, with tenths of a second in the last ten. */
	function clockText(ms: number): string {
		if (ms < 10_000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`;
		const seconds = Math.ceil(ms / 1000);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}

	function onaim(at: Point | null): void {
		aimed = at && model && myMove ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!game || !model || !myMove) return;
		const press = pressed(aimer, model, at);
		if ('refusal' in press) {
			game.tell(press.refusal);
			return;
		}
		game.place(press.aim);
		aimed = null;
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

	/** A player's name, with "(you)" for this page's own. */
	function who(side: Color): string {
		const players = game?.players;
		if (!players) return SIDE_NAME[side];
		const name = players[side].name;
		return players.you === side ? `${name} (you)` : name;
	}

	/** One side's rating in a rated game. */
	function ratingOf(ratings: GameRatings, side: Color): SideRating {
		return side === 'B' ? ratings.black : ratings.white;
	}

	/** How the game ended, in words. `toMove` is the side whose turn it was. */
	function resultText(ended: GameResult, toMove: Color): string {
		const said = ending(ended, { B: who('B'), W: who('W') });
		// The players are told who didn't move: the side whose turn it was.
		if (ended.endedBy === 'aborted') return `${said}: ${who(toMove)} didn't make a first move in time.`;
		return `${said}.`;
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
	{@const { players, result, rematch, started, ratings } = game}
	{@const { position, analysis } = model}
	{@const toMove = position.toMove}
	{@const other = toMove === 'B' ? 'W' : 'B'}
	{#snippet player(side: Color)}
		<!-- A link only once the game is over: following it mid-game would leave the game. -->
		<Name player={players[side]} link={!!result} />{#if players.you === side}&nbsp;(you){/if}{#if ratings}&nbsp;<span class="rating"
				>{rating(ratingOf(ratings, side).before)}</span
			>{/if}
	{/snippet}
	<h1>{@render player('B')} <span class="vs">vs</span> {@render player('W')}</h1>
	<div class="game">
		<div class="game-board">
			<BoardView
				{scene}
				{look}
				{aim}
				notice={game.notice}
				turn={result ? null : toMove}
				onaim={myMove ? onaim : undefined}
				onplay={myMove ? onplay : undefined}
			/>
		</div>
		<div class="game-status">
			{#each SIDES as side (side)}
				<p>
					<span class="clock" class:running={game.clocks?.told.running === side}>{clockText(game.timeLeft(side, now))}</span>
					{SIDE_NAME[side]}: {@render player(side)} · {percent(analysis.score[side])}
					{#if side === 'W'}+ {percent(position.komi)} komi{/if}
				</p>
			{/each}
			{#if result}
				{@const opponent = players.you && who(players.you === 'B' ? 'W' : 'B')}
				<p><strong>{resultText(result, toMove)}</strong></p>
				{#if ratings}
					{#each SIDES as side (side)}
						{@const moved = ratingMoved(ratingOf(ratings, side))}
						{#if moved}<p class="moved">{who(side)}: {moved}</p>{/if}
					{/each}
				{/if}
				{#if rematch?.state === 'started'}
					<p>
						{players.you ? 'You played again.' : "They're playing again."}
						<a href="/game/{rematch.game}">{players.you ? 'The rematch' : 'Watch'}</a>
					</p>
				{:else if rematch?.state === 'asked' && players.you && rematch.by !== players.you}
					<p>{opponent} asks for a rematch.</p>
					<div class="actions">
						<button class="primary" onclick={() => game?.askRematch()}>Accept</button>
						<button onclick={() => game?.noRematch()}>Decline</button>
					</div>
				{:else if rematch?.state === 'asked' && players.you}
					<p>Waiting for {opponent} to answer.</p>
					<div class="actions"><button onclick={() => game?.noRematch()}>Cancel</button></div>
				{/if}
				<div class="actions">
					{#if players.you && !rematch}<button class="primary" onclick={() => game?.askRematch()}>Rematch</button>{/if}
					<a class="button" class:primary={!players.you || !!rematch} href="/analysis?game={gameId}">Review</a>
					<a class="button" href="/">Play again</a>
				</div>
			{:else}
				<p>
					{#if players.you === toMove}Your move{:else if players.you}Waiting for {who(toMove)}{:else}{who(toMove)} to play{/if}{#if position.passes > 0}, after {who(other)} passed{/if}.
					{#if myMove}<button onclick={() => game?.pass()}>Pass</button>{/if}
					{#if game.mayAskUndo}<button onclick={() => game?.askUndo()}>Undo</button>{/if}
					{#if players.you}<button onclick={resign}>Resign</button>{/if}
				</p>
				<!-- An undo is asked of the side to move, by the side that just moved. -->
				{#if game.undo === 'asked' && players.you === toMove}
					<p>{who(other)} asks to undo their last move.</p>
					<div class="actions">
						<button class="primary" onclick={() => game?.allowUndo()}>Allow</button>
						<button onclick={() => game?.declineUndo()}>Decline</button>
					</div>
				{:else if game.undo === 'asked'}
					<p>{players.you ? `Waiting for ${who(toMove)} to answer your undo request.` : `${who(other)} asks to undo their last move.`}</p>
				{:else if game.undo === 'declined' && players.you === other}
					<p>{who(toMove)} declined to let you undo your last move.</p>
				{/if}
				{#if !started}
					{#if players.you}
						<p>
							{#if players.you === toMove}Make your first move within 20 seconds, or the game is called
								off.{:else}{who(toMove)} has 20 seconds to make a first move.{/if}
						</p>
					{/if}
				{:else}
					<!-- Only once the game has started: before then, the first-move deadline speaks for anyone absent. -->
					{#each SIDES as side (side)}
						{@const away = game.awayFor(side, now)}
						{#if away !== null && away >= LEFT_AFTER_MS}
							<p>{who(side)} has left the game.{side === toMove ? ' Their clock keeps running.' : ''}</p>
						{/if}
					{/each}
				{/if}
				{#if game.presence?.told.claimable && game.presence.told.claimable === players.you}
					<p>They've been gone a minute: you may claim the win, or keep waiting.</p>
					<div class="actions">
						<button class="primary" onclick={() => game?.claimWin()}>Claim the win</button>
					</div>
				{/if}
				{#if !players.you}<p>You're watching.</p>{/if}
			{/if}
			{#if !game.connected}<p>Reconnecting…</p>{/if}
			<GameChat
				chat={game.chat}
				you={players.you}
				over={!!result}
				named={!!me.player}
				connected={game.connected}
				onsay={(text) => game?.say(text)}
				onjoin={joinChat}
			/>
		</div>
	</div>
{/if}

<style>
	.vs {
		font-weight: normal;
	}

	.rating {
		color: var(--ink-quiet);
		font-weight: 500;
	}

	/* A side's time left, quiet unless it's the clock running. */
	.clock {
		display: inline-block;
		min-width: 4.5ch;
		margin-right: var(--space-2);
		color: var(--ink-quiet);
		font-family: var(--display);
		font-size: 1.5rem;
		font-variant-numeric: tabular-nums;
		font-weight: 700;
	}

	.clock.running {
		color: var(--ink);
	}
</style>

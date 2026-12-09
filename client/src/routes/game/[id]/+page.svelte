<script lang="ts">
	// A game between two people on different devices, refereed by the server, and open to anyone
	// with the link to watch and talk over. What the page and the server say to each other is
	// LiveGame's (#lib/live/liveGame.svelte.ts); this page seats it at the table (#lib/Table.svelte),
	// and turns presses into moves. A new game in the address, such as a rematch, gets a LiveGame of
	// its own.
	//
	// Once it's over, the page is the game's record: its moves can be stepped through, by back and
	// forward or the arrow keys, though no move can be tried on it. Review goes over it with others,
	// in the review of it going on, or one of this player's own that takes everyone here along; the
	// menu beside it has Private review, one of their own that nobody else can open.
	//
	// Two passes in a row stop play to mark dead stones: a press on the board marks or unmarks the
	// group under it, and the board and the score are shown as they'd stand without the stones
	// marked. Accept agrees to the marks; Resume play takes back both passes. A game that ended so
	// shows the stones agreed dead on its last board.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Menu from '#lib/Menu.svelte';
	import StepButtons from '#lib/analysis/StepButtons.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { stoneAt } from '#lib/board/marking.ts';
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
	/** How many of a finished game's moves are shown, stepping through it: null for all of them. */
	let stepped = $state<number | null>(null);
	const look = siteLook();

	const stopped = $derived(failed ?? game?.stopped ?? null);
	/** The board shown: as it stands, or once the game is over, after the moves stepped to. */
	const shown = $derived(game?.result && stepped !== null ? game.boardAfter(stepped) : (game?.board ?? null));
	/** The board shown with the stones marked dead taken off: while marking, or at the end of a game that ended so. */
	const marked = $derived(stepped === null ? (game?.marked ?? null) : null);
	/** How many of a finished game's moves are shown. */
	const showing = $derived(stepped ?? game?.played ?? 0);
	/** The board the score is read from: without the stones marked dead, when some are. */
	const model = $derived(marked ? boardModel(marked.board) : shown ? boardModel(shown) : null);
	const scene = $derived(marked ? marked.scene : model && boardScene(model));
	const mayMark = $derived(game?.mayMark ?? false);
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
		addEventListener('keydown', onkey);
		return () => {
			removeEventListener('pointerdown', primeChime);
			removeEventListener('keydown', primeChime);
			removeEventListener('keydown', onkey);
		};
	});

	// A LiveGame for each game the address names, closed when it names another or the page goes.
	$effect(() => {
		const id = gameId;
		failed = null;
		stepped = null;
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
					undoAsked: chime,
					reviewStarted: (review) => goto(`/review/${review}`)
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
		if (!game?.position || game.result || game.marking || game.position.toMove !== side) return null;
		return myMove && game.players?.you === side ? 'lit' : 'outlined';
	}

	function onaim(at: Point | null): void {
		if (model && myMove) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (mayMark) return mark(at);
		if (model && myMove) aiming?.play(model, at, (aim) => game?.place(aim), (why) => game?.tell(why));
	}

	/** Marks or unmarks the group of the stone pressed, while marking. */
	function mark(at: Point): void {
		const position = game?.board?.position;
		const stone = position ? stoneAt(position, at) : null;
		if (stone === null) game?.tell('Press a stone to mark its group.');
		else game?.mark(stone);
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

	/** Goes over the game in a review, as this browser's player, who's made a guest if it has none yet. */
	async function review(options: { private: boolean }): Promise<void> {
		if (!game) return;
		if (!me.player) {
			try {
				await ensurePlayer();
			} catch (e) {
				game.tell(`Couldn't start a review: ${e instanceof Error ? e.message : e}.`);
				return;
			}
			game.reconnect();
		}
		game.review(options);
	}

	/** Shows the finished game after `moves` of its moves, as far as there are: all of them at the end. */
	function stepTo(moves: number): void {
		if (!game?.result) return;
		const played = game.played;
		const kept = Math.max(0, Math.min(moves, played));
		stepped = kept === played ? null : kept;
	}

	function onkey(event: KeyboardEvent): void {
		if (!game?.result || event.target instanceof HTMLInputElement) return;
		const steps: Record<string, () => void> = {
			ArrowLeft: () => stepTo(showing - 1),
			ArrowRight: () => stepTo(showing + 1),
			Home: () => stepTo(0),
			End: () => stepTo(game?.played ?? 0)
		};
		const step = steps[event.key];
		if (!step) return;
		event.preventDefault();
		step();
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
				turn={result || live.marking ? null : position.toMove}
				ring={myMove || mayMark ? 'yours' : null}
				onaim={myMove ? onaim : undefined}
				onplay={myMove || mayMark ? onplay : undefined}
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
		{#snippet news()}
			{#if result}
				<div class="record">
					<StepButtons onstep={(forward) => stepTo(showing + (forward ? 1 : -1))} onheld={(forward) => stepTo(forward ? live.played : 0)} />
					<p>{showing === 0 ? 'The start' : `Move ${showing}`} <span class="quiet">of {live.played}</span></p>
				</div>
			{/if}
			<GameNews game={live} {now} {passEnds} />
		{/snippet}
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
				<button class:primary={!askedOfYou} onclick={() => review({ private: false })}>Review</button>
				{#if players.you}
					{#if !rematch}<button onclick={() => game?.askRematch()}>Rematch</button>{/if}
					{#if !live.byLink}
						<a class="button" href="/?size={live.size}&search={live.ratings ? 'rated' : 'casual'}">Play again</a>
					{/if}
				{/if}
				<div class="more"><Menu label="More" items={[{ label: 'Private review', onselect: () => review({ private: true }) }]} /></div>
			{:else if live.marking && players.you}
				<!-- Agreeing comes first; resuming is the way out, set quieter. -->
				<button class="primary" disabled={!mayMark || live.accepted} onclick={() => game?.accept()}>{live.accepted ? 'Accepted' : 'Accept'}</button>
				<button disabled={!mayMark} onclick={() => game?.resume()}>Resume play</button>
				<button class="plain resign" onclick={resign}>Resign</button>
			{:else if players.you}
				<!-- Always all three, so nothing moves as the moves go back and forth. -->
				<button class:final={passEnds} disabled={!myMove} onclick={() => game?.pass()}>{passEnds ? 'Pass and mark' : 'Pass'}</button>
				<button disabled={!live.mayAskUndo} onclick={() => game?.askUndo()}>Undo</button>
				<button class="plain resign" onclick={resign}>Resign</button>
			{/if}
		{/snippet}
	</Table>
{/if}

<style>
	/* Resigning, set apart from the moves; and so is the menu, once the game is over. */
	.resign,
	.more {
		margin-left: auto;
	}

	/* Back and forward through a finished game, and the move shown. */
	.record {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.record p {
		margin: 0;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.quiet {
		color: var(--ink-quiet);
		font-weight: 400;
	}
</style>

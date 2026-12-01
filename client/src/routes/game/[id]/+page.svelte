<script lang="ts">
	// A game between two people on different devices, refereed by the server, and open to anyone
	// with the link to watch. A move goes to the server, which checks it with the same rules,
	// saves it, and sends it to everyone in the game. The board moves when it comes back, and
	// checks itself against the server's fingerprint of the position each time. The server keeps
	// the time too: with each move it says how long each side has left, and the page counts down
	// the running clock from there.
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim, type BoardModel } from '#lib/board/model.ts';
	import { SIDE_NAME, percent, pressed } from '#lib/board/play.ts';
	import { emptyPosition, isStep, type Color, type Move, type Point, type Rules } from '#lib/board/rules.ts';
	import Name from '#lib/live/Name.svelte';
	import { liveSocket, type LiveSocket } from '#lib/live/socket.ts';
	import type { Clocks, FromBrowser, GameResult, PlayerName, Refusal, ToBrowser } from '#lib/live/wire.ts';

	type GameMessage = Extract<ToBrowser, { type: 'game' }>;
	type MovedMessage = Extract<ToBrowser, { type: 'moved' }>;

	/** Why the server didn't play what this page sent, in words. */
	const REFUSED: Record<Refusal, string> = {
		gameOver: 'The game is over.',
		watching: "You're watching this game.",
		notYourMove: "It's not your move.",
		outOfDate: 'Your board was behind. It has caught up.',
		illegal: "The rules don't allow that move.",
		notSaved: "The server couldn't save that move. Try again."
	};

	const gameId = page.params.id ?? '';
	const SIDES: readonly Color[] = ['B', 'W'];

	let rules: Rules;
	let aimer: Aimer;
	let socket: LiveSocket<FromBrowser> | undefined;

	/** The players, and the side this page plays, or null when it's watching. */
	let players = $state.raw<{ B: PlayerName; W: PlayerName; you: Color | null } | null>(null);
	/** The board after every move the server has sent. */
	let model = $state.raw<BoardModel | null>(null);
	/** How many moves `model` has had. */
	let played = $state(0);
	let result = $state.raw<GameResult | null>(null);
	/** The clocks as the server last told them, and when that arrived, by this page's own clock. */
	let clocks = $state.raw<{ told: Clocks; at: number } | null>(null);
	/** This page's own clock, ticking while a side's clock runs. */
	let now = $state(performance.now());
	let connected = $state(false);
	/** Why the page can't go on, when it can't: shown in place of the game. */
	let stopped = $state.raw<{ text: string; reload: boolean } | null>(null);

	let aimed = $state.raw<Aim | null>(null);
	/** What this page sent and the server hasn't answered yet. A placement stays drawn until then. */
	let sent = $state.raw<Aim | 'pass' | null>(null);
	let notice = $state.raw<{ text: string } | null>(null);
	let look = $state.raw(defaultLook(false));

	const scene = $derived(model && boardScene(model));
	const showing = $derived(sent && sent !== 'pass' ? sent : aimed);
	const aim = $derived.by(() => {
		if (!showing || !model) return null;
		const after = aimer.after(showing);
		return { after: boardScene(after), marks: aimMarks(showing, model, after) };
	});
	const myMove = $derived(
		connected && !result && !sent && !!players?.you && model?.position.toMove === players.you
	);

	$effect(() => {
		if (!clocks?.told.running) return;
		const ticking = setInterval(() => (now = performance.now()), 100);
		return () => clearInterval(ticking);
	});

	onMount(() => {
		const stopFollowing = followSystemLook((systemLook) => (look = systemLook));
		let left = false;
		// A game's id is a number; anything else is a mistyped link.
		if (/^\d+$/.test(gameId)) connect(() => left);
		else stop("There's no such game.", false);
		return () => {
			left = true;
			stopFollowing();
			socket?.close();
		};
	});

	/** Loads the rules, then opens the game's socket, unless the page has been left meanwhile. */
	async function connect(left: () => boolean): Promise<void> {
		try {
			rules = await loadRules();
		} catch (e) {
			return stop(`Couldn't load the rules: ${e instanceof Error ? e.message : e}.`, true);
		}
		if (left()) return;
		aimer = createAimer(rules);
		socket = liveSocket<ToBrowser, FromBrowser>(`/ws/game/${gameId}`, {
			onopen: () => {
				connected = true;
				join();
			},
			onmessage: receive,
			ondrop: () => (connected = false)
		});
	}

	/** Asks for the game, saying how many of its moves this page already has. */
	function join(): void {
		socket?.send({ type: 'join', rules: rules.version, seen: model ? played : 0 });
	}

	function receive(message: ToBrowser): void {
		switch (message.type) {
			case 'game':
				return start(message);
			case 'moved':
				return moved(message);
			case 'ended':
				result = message.result;
				tell(message.clocks);
				aimed = null;
				return;
			case 'refused':
				sent = null;
				notice = { text: REFUSED[message.reason] };
				if (message.reason === 'outOfDate') startOver();
				return;
			case 'reload':
				return stop('This page is out of date: the rules have changed since it was loaded.', true);
			case 'missing':
				return stop("There's no such game.", false);
			case 'unreadable':
				return stop(
					`This game can't be shown: the rules have changed since it was played, and from move ${message.from} they no longer replay it as it went.`,
					false
				);
		}
	}

	/** Takes in the game: the players, and the moves this page doesn't have yet. */
	function start(game: GameMessage): void {
		players = { B: game.black, W: game.white, you: game.you };
		result = game.result;
		tell(game.clocks);
		sent = null; // a move sent before a reconnection is among `game.moves` if it was played
		const fromScratch = game.first === 0;
		if (fromScratch) {
			const position = emptyPosition(game.radius, game.komi);
			model = boardModel({ position, analysis: rules.analyze(position) });
			played = 0;
		}
		if (game.first !== played || !game.moves.every(apply)) return startOver();
		if (rules.fingerprint(model!.position) !== game.fingerprint) {
			// Behind is mended by starting over. A board that differs even then disagrees with the
			// server's rules, and playing on would only show a game the server isn't refereeing.
			if (fromScratch) stop("This board disagrees with the server's.", true);
			else startOver();
		}
	}

	/** Takes in a move the server played: this page's own, its opponent's, or one it's watching. */
	function moved({ number, move, fingerprint, clocks }: MovedMessage): void {
		tell(clocks);
		// While starting over, the game asked for will include this move.
		if (!model) return;
		if (number !== played + 1 || !apply(move) || rules.fingerprint(model.position) !== fingerprint) {
			return startOver();
		}
		sent = null;
	}

	/** Plays a move the server played on this board. False if the rules here refuse it. */
	function apply(move: Move): boolean {
		if (!model) return false;
		const step = rules.play(model.position, move);
		if (!isStep(step)) return false;
		model = boardModel(step);
		played += 1;
		return true;
	}

	/** Takes in the clocks as the server tells them now. */
	function tell(told: Clocks): void {
		now = performance.now();
		clocks = { told, at: now };
	}

	/** A side's time left now, in milliseconds: as told, less the time since if theirs is running. */
	function timeLeft(side: Color): number {
		if (!clocks) return 0;
		const { told, at } = clocks;
		const left = side === 'B' ? told.blackMs : told.whiteMs;
		return told.running === side ? Math.max(0, left - (now - at)) : left;
	}

	/** Time left as minutes and seconds, with tenths of a second in the last ten. */
	function clockText(ms: number): string {
		if (ms < 10_000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`;
		const seconds = Math.ceil(ms / 1000);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}

	/** Forgets the board and asks for the whole game again. */
	function startOver(): void {
		model = null;
		played = 0;
		sent = null;
		join();
	}

	function stop(text: string, reload: boolean): void {
		stopped = { text, reload };
		socket?.close();
	}

	function onaim(at: Point | null): void {
		aimed = at && model && myMove ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!model || !myMove) return;
		const press = pressed(aimer, model, at);
		if ('refusal' in press) {
			notice = { text: press.refusal };
			return;
		}
		send({ kind: 'place', x: press.aim.at.x, y: press.aim.at.y });
		sent = press.aim;
		aimed = null;
	}

	function pass(): void {
		if (!myMove) return;
		send({ kind: 'pass' });
		sent = 'pass';
	}

	function send(move: Move): void {
		socket?.send({ type: 'move', number: played + 1, move });
	}

	function resign(): void {
		if (confirm('Resign this game?')) socket?.send({ type: 'resign' });
	}

	/** A player's name, with "(you)" for this page's own. */
	function who(side: Color): string {
		if (!players) return SIDE_NAME[side];
		const name = players[side].name;
		return players.you === side ? `${name} (you)` : name;
	}

	/** How the game ended, in words. `toMove` is the side whose turn it was. */
	function resultText(ended: GameResult, toMove: Color): string {
		const winner = ended.winner;
		switch (ended.endedBy) {
			case 'passes':
				return winner ? `${who(winner)} wins by ${percent(ended.margin ?? 0)}.` : 'A tie.';
			case 'resignation':
				return winner ? `${who(winner)} wins: ${who(winner === 'B' ? 'W' : 'B')} resigned.` : '';
			case 'interrupted':
				return 'The game was interrupted when the server restarted.';
			case 'aborted':
				return `${who(toMove)} didn't make a first move in time, so the game was called off.`;
			case 'time':
				return winner ? `${who(winner)} wins: ${who(winner === 'B' ? 'W' : 'B')} ran out of time.` : '';
		}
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
{:else if !players || !model || !scene}
	<p>Loading the game…</p>
{:else}
	{@const { position, analysis } = model}
	{@const toMove = position.toMove}
	{@const other = toMove === 'B' ? 'W' : 'B'}
	{#snippet player(side: Color)}
		<Name player={players![side]} />{#if players!.you === side}&nbsp;(you){/if}
	{/snippet}
	<h1>{@render player('B')} <span class="vs">vs</span> {@render player('W')}</h1>
	<div class="game">
		<div class="game-board">
			<BoardView
				{scene}
				{look}
				{aim}
				{notice}
				turn={result ? null : toMove}
				onaim={myMove ? onaim : undefined}
				onplay={myMove ? onplay : undefined}
			/>
		</div>
		<div class="game-status">
			{#each SIDES as side (side)}
				<p>
					<span class="clock" class:running={clocks?.told.running === side}>{clockText(timeLeft(side))}</span>
					{SIDE_NAME[side]}: {@render player(side)} · {percent(analysis.score[side])}
					{#if side === 'W'}+ {percent(position.komi)} komi{/if}
				</p>
			{/each}
			{#if result}
				<p><strong>{resultText(result, toMove)}</strong></p>
				<div class="actions">
					<a class="button primary" href="/analysis?game={gameId}">Review</a>
					<a class="button" href="/">Play again</a>
				</div>
			{:else}
				<p>
					{#if players.you === toMove}Your move{:else if players.you}Waiting for {who(toMove)}{:else}{who(toMove)} to play{/if}{#if position.passes > 0}, after {who(other)} passed{/if}.
					{#if myMove}<button onclick={pass}>Pass</button>{/if}
					{#if players.you}<button onclick={resign}>Resign</button>{/if}
				</p>
				{#if played < 2 && players.you}
					<p>
						{#if players.you === toMove}Make your first move within 20 seconds, or the game is called
							off.{:else}{who(toMove)} has 20 seconds to make a first move.{/if}
					</p>
				{/if}
				{#if !players.you}<p>You're watching.</p>{/if}
			{/if}
			{#if !connected}<p>Reconnecting…</p>{/if}
		</div>
	</div>
{/if}

<style>
	.vs {
		font-weight: normal;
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

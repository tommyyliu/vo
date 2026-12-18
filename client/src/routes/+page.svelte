<script lang="ts">
	// The front door, one click from a game. Above a line, what every way of playing shares: the board
	// size, and the time. Below it the ways: online with whoever's around, the one to press first;
	// then against the bot at a level, and with a friend sent a link or at this screen. Nobody chooses
	// a side: it's drawn when the game starts. A game with a friend is casual; online, an account
	// chooses a rated game or a casual one (see PlayOnline). The size is the standard one, 12, unless
	// it's changed from the game settings dial beside it, which says the one clock too, or the
	// address asks for another (/?size=19). Play again, at the end of a game found online, comes
	// here searching for another like it at once (/?size=12&search=casual).
	//
	// A link's maker waits for their friend here, in place of the ways to play, the address saying
	// which link (/?link=…) so a reload keeps waiting. A link found closed when it was opened brings
	// its friend here, told once that its maker isn't waiting any more (`page.state.gone`).
	//
	// Beside the choosing, who's waiting, each with Play to take their game; under it, the games
	// being played as boards, or, with none, the games finished lately. Someone who hasn't finished
	// a game yet sees a sample board and a line on what the game is, before the choosing. On a phone:
	// the choosing, who's waiting, the games, then that line last.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import GameSettings from '#lib/GameSettings.svelte';
	import { LADDER_SIZES, sizeAsked, STANDARD_SIZE } from '#lib/board/sizes.ts';
	import { LEVEL_NAME, LEVELS } from '#lib/bot/levels.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { glanceOf } from '#lib/board/marking.ts';
	import SampleGlance from '#lib/board/SampleGlance.svelte';
	import GameCard from '#lib/live/GameCard.svelte';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import WaitingForFriend from '#lib/live/WaitingForFriend.svelte';
	import WaitingNow from '#lib/live/WaitingNow.svelte';
	import { call } from '#lib/live/api.ts';
	import { chime, primeChime } from '#lib/live/chime.ts';
	import { getChallenge, makeChallenge } from '#lib/live/challenges.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import { PlayLobby } from '#lib/live/playLobby.svelte.ts';
	import { WatchList } from '#lib/live/watchList.svelte.ts';
	import type { Profile } from '#lib/live/wire.ts';
	import { endedHow, STANDARD_CLOCK } from '#lib/words.ts';

	/** How many games show under the choosing. */
	const GAMES_SHOWN = 3;

	let size = $state(STANDARD_SIZE);
	let making = $state(false);
	const lobby = new PlayLobby({
		// This page's game has begun: it goes there, with a sound if nobody's looking.
		started: (game) => {
			if (document.hidden) chime();
			goto(`/game/${game}`);
		}
	});
	/** Whether Play online is searching, or about to: the size it searches for can't change meanwhile. */
	const searching = $derived(lobby.yours !== null || lobby.busy);
	const games = new WatchList();
	/** Whether this browser's player has yet to finish a game, once that's known. */
	let newHere = $state<boolean | null>(null);
	/** The link this page waits on for a friend, while it does. */
	let link = $state<string | null>(null);
	/** Whether the notice of a closed link was closed. */
	let noticeClosed = $state(false);
	let error = $state('');

	// The page is prerendered, so the address is read once it's open: the size it asks for, a link to
	// wait on, and a search to start. A search started, the address says no more of it, so a reload
	// doesn't search again.
	onMount(() => {
		const address = new URLSearchParams(location.search);
		size = sizeAsked(address, size);
		const asked = address.get('link');
		if (asked) resume(asked);
		const search = address.get('search');
		if (search === 'rated' || search === 'casual') {
			// A rated game from before its size left the ladder is played again casual.
			lobby.playOnline(size, search === 'rated' && LADDER_SIZES.includes(size));
			goto('/', { replace: true, shallow: true });
		}
		const stopRefreshing = games.start();
		// The boards wait for the rules, which work out each one's land.
		loadRules().then((rules) =>
			games.drawWith({ game: ({ position, last, dead }) => glanceOf(rules, position, last, dead) })
		);
		// Leaving Play ends this tab's search.
		return () => {
			stopRefreshing();
			lobby.close();
		};
	});

	/** Who this browser plays as. Derived, so it changes only when the name does. */
	const playingAs = $derived(me.player?.name ?? null);

	// The server knows whose socket it is by the browser's cookie, so the socket is opened again
	// whenever the browser starts playing as someone else, such as when it becomes a guest. Once
	// it's known who that is, so the lobby isn't joined twice over.
	$effect(() => {
		if (me.known) lobby.connect(playingAs);
	});

	// Whether they've finished a game: their profile lists those, newest first.
	$effect(() => {
		if (!me.known) return;
		const name = playingAs;
		if (name === null) {
			newHere = true;
			return;
		}
		call<Profile>('GET', `/players/${encodeURIComponent(name)}`).then(
			(profile) => {
				if (playingAs === name) newHere = profile.games.length === 0;
			},
			// Unknown: the line on what the game is does no harm.
			() => {
				if (playingAs === name) newHere = true;
			}
		);
	});

	/** Waits again on a link of this player's that's still open, as after a reload. */
	async function resume(id: string): Promise<void> {
		try {
			const challenge = await getChallenge(id);
			if (challenge.game !== null) await goto(`/game/${challenge.game}`, { replace: true });
			else if (challenge.yours && challenge.status !== 'cancelled') {
				size = challenge.size;
				link = id;
			} else stopWaiting();
		} catch {
			// Not a link of anyone's: there's nothing to wait on.
			stopWaiting();
		}
	}

	async function playAFriend(): Promise<void> {
		making = true;
		error = '';
		// Readied by this press, for when the friend accepts while the tab is hidden.
		primeChime();
		try {
			const { id } = await makeChallenge(size);
			link = id;
			await goto(`/?link=${id}`, { replace: true, shallow: true });
		} catch (e) {
			show(e);
		}
		making = false;
	}

	/** Someone's game is being taken: a link of this page's is waited on no longer. */
	function taking(): void {
		if (link) stopWaiting();
	}

	function stopWaiting(): void {
		link = null;
		goto('/', { replace: true, shallow: true });
	}

	/** Shows what went wrong. */
	function show(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
	}
</script>

<svelte:head>
	<title>Vo · Voronoi Go</title>
</svelte:head>

<h1 class="visually-hidden">Play</h1>

<!-- Laid out once it's known whether this player is new, so nothing moves when it is. -->
{#if newHere !== null}
	<div class="play" class:new={newHere}>
		{#if newHere}
			<aside class="new-here">
				<div class="sample"><SampleGlance px={300} /></div>
				<p>
					<strong>New here?</strong> Go without the grid. Every stone claims the ground nearest it; control more of
					the board than your opponent to win.
				</p>
			</aside>
		{/if}

		<div class="choosing">
			{#if page.state.gone && !noticeClosed}
				<div class="notice" role="status">
					<p>{page.state.gone} isn't waiting any more.</p>
					<button class="plain" aria-label="Close" onclick={() => (noticeClosed = true)}>×</button>
				</div>
			{/if}

			<div class="shared" class:faded={searching || link !== null}>
				<div class="size-row">
					<p class="size">Size {size}</p>
					<GameSettings bind:size disabled={searching || link !== null} />
				</div>
				<p class="quiet">{STANDARD_CLOCK}</p>
			</div>

			{#if link}
				<WaitingForFriend {link} cancelled={stopWaiting} />
			{:else}
				<PlayOnline {lobby} {size}>
					<div class="ways">
						<span class="quiet">Play a bot</span>
						<span class="options">
							{#each LEVELS as level (level)}
								<a href="/play/bot?level={level}&size={size}">{LEVEL_NAME[level]}</a>
							{/each}
						</span>
						<span class="quiet">Play a friend</span>
						<span class="options">
							<button class="link" onclick={playAFriend} disabled={making}>Send a link</button>
							<a href="/play/local?size={size}">Same device</a>
						</span>
					</div>
				</PlayOnline>
			{/if}

			{#if !lobby.connected}<p class="quiet">Reconnecting…</p>{/if}
			{#if lobby.error}<p role="alert">{lobby.error}</p>{/if}
			{#if error}<p role="alert">{error}</p>{/if}
		</div>

		<aside class="waiting">
			<WaitingNow {lobby} ontake={taking} />
		</aside>

		{#if games.watching}
			{@const { live, finished } = games.watching}
			{#if live.length}
				<section class="games" aria-labelledby="live-now">
					<h2 id="live-now">
						Live now&nbsp;<span class="count">{live.length}</span>
						<a class="more" href="/watch">More on Watch</a>
					</h2>
					<ul>
						{#each live.slice(0, GAMES_SHOWN) as game (game.id)}
							{@const howFar = game.played === 0 ? 'No moves yet' : `Move ${game.played}`}
							<GameCard
								{game}
								scene={games.board(game.id)}
								href="/game/{game.id}"
								opens="Watch"
								px={200}
								line="Size {game.size} · {howFar}"
								toPlay={game.position.toMove}
							/>
						{/each}
					</ul>
				</section>
			{:else if finished.length}
				<section class="games" aria-labelledby="finished-lately">
					<h2 id="finished-lately">Finished lately <a class="more" href="/watch">More on Watch</a></h2>
					<p class="quiet">Nothing is being played right now.</p>
					<ul>
						{#each finished.slice(0, GAMES_SHOWN) as game (game.id)}
							<GameCard
								{game}
								scene={games.board(game.id)}
								href="/game/{game.id}"
								opens="Open"
								px={200}
								line="Size {game.size} · {endedHow(game.result)}"
								winner={game.result.winner}
							/>
						{/each}
					</ul>
				</section>
			{/if}
		{/if}
	</div>
{/if}

<style>
	/* A word on how the page was come to, atop the column, until it's closed. */
	.notice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		border-radius: 1rem;
		background: var(--panel);
		font-weight: 600;
	}

	.notice p {
		margin: 0;
	}

	.notice button {
		width: 2.5rem;
		padding: 0;
		font-size: 1.25rem;
	}

	/* On a phone, and anything up to a small laptop, one column: the choosing, who's waiting, the
	   games, then what the game is. */
	.play {
		display: grid;
		grid-template-areas: 'choosing' 'waiting' 'games' 'new';
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-5);
		margin-top: var(--space-4);
	}

	.choosing {
		grid-area: choosing;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.waiting {
		grid-area: waiting;
	}

	.games {
		grid-area: games;
	}

	.new-here {
		grid-area: new;
	}

	/* Wider: who's waiting is a sidebar beside the choosing, and the games run under both. Someone
	   new sees what the game is first, in a column of its own. */
	@media (min-width: 60rem) {
		.play {
			grid-template-areas: 'choosing waiting' 'games games';
			grid-template-columns: minmax(0, 1fr) 17rem;
			column-gap: var(--space-5);
		}

		.play.new {
			/* The games under the choosing, not under New here?, which isn't about them. */
			grid-template-areas: 'new choosing waiting' '. games games';
			grid-template-columns: minmax(12rem, 16rem) minmax(0, 1fr) 17rem;
		}
	}

	.sample :global(svg),
	.sample > :global(div) {
		width: 100%;
		max-width: 18.75rem;
		height: auto;
		aspect-ratio: 1;
		border-radius: 0.375rem;
	}

	.new-here p {
		margin: var(--space-3) 0 0;
		color: var(--ink-quiet);
		font-size: 0.9375rem;
	}

	.new-here strong {
		color: var(--ink);
	}

	/* What every way of playing shares, set off from the ways by a line: the size and the time no
	   wider than the column of text the ways are, however wide the line. */
	.shared {
		padding-bottom: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.shared > * {
		max-width: var(--text-width);
	}

	/* While waiting, the choices fade: they say what's waited for. The settings dial greys itself. */
	.shared > .quiet {
		margin-top: var(--space-3);
	}

	.faded .size,
	.faded > .quiet {
		opacity: 0.5;
	}

	/* The size, and beside it the dial for the settings. */
	.size-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.size {
		margin: 0;
		font: 700 clamp(3.5rem, 2rem + 6vw, 4.5rem) / 1 var(--display);
		letter-spacing: -0.04em;
	}

	.quiet {
		margin: var(--space-2) 0 0;
		color: var(--ink-quiet);
	}

	/* Each other way to play: its name, then the games it starts. */
	.ways {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: var(--space-3) var(--space-5);
	}

	.ways .quiet {
		margin: 0;
	}

	.options {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		font-weight: 500;
	}

	.choosing [role='alert'],
	.choosing > .quiet {
		margin: 0;
	}

	/* The games under the choosing: a few boards in a row, and the way to Watch beside the heading. */
	.games h2 {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		margin-bottom: var(--space-4);
	}

	/* In the text's face, so the number reads as a count beside the heading, not part of it. */
	.count {
		font-family: var(--text);
		font-weight: 500;
		color: var(--ink-quiet);
	}

	.more {
		margin-left: var(--space-4);
		font: 500 1rem var(--text);
		letter-spacing: normal;
	}

	.games > .quiet {
		margin: calc(-1 * var(--space-3)) 0 var(--space-4);
	}

	.games ul {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 12.5rem));
		gap: var(--space-4) var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* On a phone, two a row, so the third, alone on a row, isn't shown. */
	@media (max-width: 40rem) {
		.games ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--space-4) var(--space-3);
		}

		.games ul > :global(li:nth-child(3)) {
			display: none;
		}
	}
</style>

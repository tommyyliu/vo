<script lang="ts">
	// Watch: the games being played now, and the games finished lately, each as its board, large
	// enough to read, with its players and how far in it is or how it ended. A live board opens the
	// game to watch; a finished one, its review. Each list shows a few, and Show more brings the next
	// few, when there are more. What the list holds and when it's asked for again is WatchList's
	// (#lib/live/watchList.svelte.ts); this page draws it.
	import { onMount } from 'svelte';
	import BoardGlance from '#lib/board/BoardGlance.svelte';
	import { loadRules } from '#lib/board/load.ts';
	import { glanceScene } from '#lib/board/model.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import Name from '#lib/live/Name.svelte';
	import { WatchList, type ListedGame } from '#lib/live/watchList.svelte.ts';
	import { ending, rating, SIDE_NAME } from '#lib/words.ts';

	/** How many of a list show at first, and how many more each Show more brings. */
	const FEW = 6;
	/** A board's size in CSS pixels, before the page scales it to its column. */
	const LIVE_PX = 320;
	const FINISHED_PX = 200;

	const list = new WatchList();
	const look = siteLook();
	let liveShown = $state(FEW);
	let finishedShown = $state(FEW);

	onMount(() => {
		const stopRefreshing = list.start();
		// The boards wait for the rules, which work out each one's land.
		loadRules().then((rules) =>
			list.drawWith(({ position, last }) => glanceScene(position, rules.analyze(position), last))
		);
		const onVisible = () => {
			if (document.visibilityState === 'visible') list.cameIntoView();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			stopRefreshing();
			document.removeEventListener('visibilitychange', onVisible);
		};
	});
</script>

<svelte:head>
	<title>Watch · Vo</title>
</svelte:head>

<!-- A game: its board, which opens it, then each player, and a line on how far it's come. -->
{#snippet card(game: ListedGame, href: string, opens: string, px: number, line: string)}
	{@const scene = list.board(game.id)}
	<li>
		<a class="board" {href} aria-label="{opens} {game.black.name} and {game.white.name}">
			{#if scene}
				<BoardGlance {scene} look={look.current} {px} />
			{:else}
				<div class="no-board"></div>
			{/if}
		</a>
		{#each ['B', 'W'] as const as side (side)}
			{@const player = side === 'B' ? game.black : game.white}
			{@const sideRating = game.ratings && (side === 'B' ? game.ratings.black : game.ratings.white)}
			<p class="player">
				<span class="stone {side === 'B' ? 'black' : 'white'}" role="img" aria-label={SIDE_NAME[side]}></span>
				<Name {player} link />
				{#if sideRating}<span class="quiet">{rating(sideRating.before)}</span>{/if}
			</p>
		{/each}
		<p class="quiet line">{line}</p>
	</li>
{/snippet}

<h1>Watch</h1>
{#if list.failed}<p role="alert">{list.failed}</p>{/if}
{#if list.watching}
	{@const { live, finished } = list.watching}
	<section aria-labelledby="live-now">
		<h2 id="live-now">Live now{#if live.length}&nbsp;<span class="count">{live.length}</span>{/if}</h2>
		{#if live.length}
			<ul class="games live">
				{#each live.slice(0, liveShown) as game (game.id)}
					{@const howFar = game.played === 0 ? 'no moves yet' : `move ${game.played}`}
					{@render card(game, `/game/${game.id}`, 'Watch', LIVE_PX, `Size ${game.size} · ${howFar} · ${SIDE_NAME[game.position.toMove]} to play`)}
				{/each}
			</ul>
			{#if live.length > liveShown}
				<button onclick={() => (liveShown += FEW)}>Show more</button>
			{/if}
		{:else}
			<div class="nothing">
				<p>Nothing is being played right now.</p>
				<a class="button primary" href="/">Play online</a>
			</div>
		{/if}
	</section>

	<section aria-labelledby="finished-lately">
		<h2 id="finished-lately">Finished lately</h2>
		{#if finished.length}
			<ul class="games finished">
				{#each finished.slice(0, finishedShown) as game (game.id)}
					{@const names = { B: game.black.name, W: game.white.name }}
					{@render card(game, `/analysis?game=${game.id}`, 'Review', FINISHED_PX, `Size ${game.size} · ${ending(game.result, names)}`)}
				{/each}
			</ul>
			{#if finished.length > finishedShown}
				<button onclick={() => (finishedShown += FEW)}>Show more</button>
			{/if}
		{:else}
			<p class="quiet">No games have finished in the last day.</p>
		{/if}
	</section>
{:else if !list.failed}
	<p>Loading…</p>
{/if}

<style>
	h1 {
		margin-bottom: var(--space-5);
	}

	section {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-4);
		margin-bottom: var(--space-5);
	}

	h2 {
		margin: 0;
	}

	.count {
		color: var(--ink-quiet);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	/* Boards in a grid, each as wide as its column: a live one larger than a finished one. On a
	   phone, two a row. */
	.games {
		display: grid;
		gap: var(--space-4) var(--space-3);
		align-self: stretch;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.live {
		grid-template-columns: repeat(auto-fill, minmax(15rem, 20rem));
	}

	.finished {
		grid-template-columns: repeat(auto-fill, minmax(10rem, 12.5rem));
	}

	@media (max-width: 40rem) {
		.live,
		.finished {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	li {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	.board {
		display: block;
		margin-bottom: var(--space-2);
		border-radius: 0.375rem;
	}

	.board :global(svg),
	.no-board {
		width: 100%;
		height: auto;
		aspect-ratio: 1;
	}

	.no-board {
		border-radius: 0.375rem;
		background: var(--panel);
	}

	/* A player: their stone, name, and rating if the game is rated. */
	.player {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		overflow: hidden;
		font-weight: 600;
		white-space: nowrap;
	}

	.player .quiet {
		font-weight: 400;
	}

	.player :global(a) {
		text-decoration: none;
	}

	.player :global(a:hover) {
		text-decoration: underline;
	}

	.stone {
		flex: none;
		width: 0.85rem;
		height: 0.85rem;
		border-radius: 50%;
	}

	/* Each ringed, so a black stone shows on a dark page as a white one does on a light one. */
	.stone {
		box-shadow: inset 0 0 0 1.5px var(--ink-quiet);
	}

	.stone.black {
		background: var(--black-stone);
	}

	.stone.white {
		background: var(--white-stone);
	}

	.line {
		margin-top: var(--space-1);
		font-size: 0.875rem;
	}

	/* Nothing live: says so, and offers a game. */
	.nothing {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		align-self: stretch;
		padding: var(--space-4);
		border: 1px dashed var(--line);
		border-radius: 1rem;
		font-weight: 500;
	}
</style>

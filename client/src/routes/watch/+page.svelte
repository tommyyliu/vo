<script lang="ts">
	// Watch: the games being played now, and the games finished lately, each as its board, large
	// enough to read, with its players and how far in it is or how it ended. The side to play is
	// outlined, and a winner stands out, the other player quiet. A live board opens the game to
	// watch; a finished one, its review. Each list shows a few, and Show more brings the next few,
	// when there are more. What the list holds and when it's asked for again is WatchList's
	// (#lib/live/watchList.svelte.ts); this page draws it.
	import { onMount } from 'svelte';
	import BoardGlance from '#lib/board/BoardGlance.svelte';
	import { loadRules } from '#lib/board/load.ts';
	import { glanceScene } from '#lib/board/model.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import Name from '#lib/live/Name.svelte';
	import { WatchList, type ListedGame } from '#lib/live/watchList.svelte.ts';
	import type { Side } from '#lib/live/wire.ts';
	import { endedHow, rating, SIDE_NAME } from '#lib/words.ts';

	/** How many of a list show at first, and how many more each Show more brings. */
	const FEW = 6;
	/** A board's size in CSS pixels, before the page scales it to its column. */
	const LIVE_PX = 320;
	const FINISHED_PX = 200;

	/** A game as a card shows it. */
	interface Card {
		game: ListedGame;
		/** Where its board goes, and what that's called: "Watch" or "Review". */
		href: string;
		opens: string;
		px: number;
		/** How far in it is, or how it ended. */
		line: string;
		/** The side to play, in a live game. */
		toPlay?: Side;
		/** The winner, in a finished game. */
		winner?: Side | null;
	}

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
{#snippet card({ game, href, opens, px, line, toPlay, winner }: Card)}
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
			<p class="player" class:lost={winner && winner !== side}>
				<span
					class="stone"
					class:to-play={toPlay === side}
					style:--stone={look.current[side].stone}
					style:--rim={look.current[side].rim}
					style:--land={look.current[side].open}
					role="img"
					aria-label={SIDE_NAME[side]}
				></span>
				<Name {player} link />
				{#if sideRating}<span class="quiet">{rating(sideRating.before)}</span>{/if}
				{#if toPlay === side}<span class="visually-hidden">to play</span>{/if}
				{#if winner === side}<span class="visually-hidden">won</span>{/if}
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
					{@const howFar = game.played === 0 ? 'No moves yet' : `Move ${game.played}`}
					{@render card({
						game,
						href: `/game/${game.id}`,
						opens: 'Watch',
						px: LIVE_PX,
						line: `Size ${game.size} · ${howFar}`,
						toPlay: game.position.toMove
					})}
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
					{@render card({
						game,
						href: `/analysis?game=${game.id}`,
						opens: 'Review',
						px: FINISHED_PX,
						line: `Size ${game.size} · ${endedHow(game.result)}`,
						winner: game.result.winner
					})}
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

	/* In the text's face, so the number reads as a count beside the heading, not part of it. */
	.count {
		font-family: var(--text);
		font-weight: 500;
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

	/* A player: their stone, name, and rating if the game is rated. A long name is cut short, never
	   its guest tag or rating. */
	.player {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 600;
		white-space: nowrap;
	}

	.player > :global(*) {
		flex: none;
	}

	.player > :global(a) {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.player > :global(.tag) {
		margin-left: 0;
	}

	/* The loser of a finished game, quiet, so the winner stands out. */
	.player.lost {
		color: var(--ink-quiet);
		font-weight: 400;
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

	/* A side's stone as the board draws it, on a patch of its land: the two sides tell apart on any
	   page, and match the board above. Softened on a light page, where the stones show anyway; full
	   on a dark one, where a black stone needs its land behind it. The side to play is outlined in
	   ink. */
	.stone {
		--radius: 0.4rem;
		flex: none;
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 0.3rem;
		background: radial-gradient(
			circle,
			var(--stone) 0 var(--radius),
			var(--rim) var(--radius) calc(var(--radius) + 1px),
			light-dark(color-mix(in srgb, var(--land) 55%, transparent), var(--land))
				calc(var(--radius) + 1px)
		);
	}

	.stone.to-play {
		outline: 2px solid var(--ink);
		outline-offset: 1px;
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

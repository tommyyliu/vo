<script lang="ts">
	// Watch: the games being played now, and the games finished lately, each as its board, large
	// enough to read, with its players and how far in it is or how it ended. The side to play is
	// outlined, and a winner stands out, the other player quiet (GameCard). A live board opens the
	// game to watch; a finished one, its review. Each list shows a few, and Show more brings the next
	// few, when there are more. What the list holds and when it's asked for again is WatchList's
	// (#lib/live/watchList.svelte.ts); this page draws it.
	import { onMount } from 'svelte';
	import { loadRules } from '#lib/board/load.ts';
	import { glanceScene } from '#lib/board/model.ts';
	import GameCard from '#lib/live/GameCard.svelte';
	import { WatchList } from '#lib/live/watchList.svelte.ts';
	import { endedHow } from '#lib/words.ts';

	/** How many of a list show at first, and how many more each Show more brings. */
	const FEW = 6;
	/** A board's size in CSS pixels, before the page scales it to its column. */
	const LIVE_PX = 320;
	const FINISHED_PX = 200;

	const list = new WatchList();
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
					<GameCard
						{game}
						scene={list.board(game.id)}
						href="/game/{game.id}"
						opens="Watch"
						px={LIVE_PX}
						line="Size {game.size} · {howFar}"
						toPlay={game.position.toMove}
					/>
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
					<GameCard
						{game}
						scene={list.board(game.id)}
						href="/analysis?game={game.id}"
						opens="Review"
						px={FINISHED_PX}
						line="Size {game.size} · {endedHow(game.result)}"
						winner={game.result.winner}
					/>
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

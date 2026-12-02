<script lang="ts">
	// Watch: the games being played now, each with its board as it stands and a way in to watch it,
	// and the games finished lately, each to review. What the list holds and when it's asked for
	// again is WatchList's (#lib/live/watchList.svelte.ts); this page draws it.
	import { onMount } from 'svelte';
	import BoardGlance from '#lib/board/BoardGlance.svelte';
	import { loadRules } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { glanceScene } from '#lib/board/model.ts';
	import Name from '#lib/live/Name.svelte';
	import { WatchList } from '#lib/live/watchList.svelte.ts';
	import { ending, rating } from '#lib/words.ts';

	/** A live game's board, in CSS pixels. */
	const GLANCE_PX = 112;

	const list = new WatchList();
	let look = $state.raw(defaultLook(false));

	onMount(() => {
		const stopFollowing = followSystemLook((systemLook) => (look = systemLook));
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
			stopFollowing();
			stopRefreshing();
			document.removeEventListener('visibilitychange', onVisible);
		};
	});
</script>

<svelte:head>
	<title>Watch · Vo</title>
</svelte:head>

<div class="watch">
	<h1>Watch</h1>
	{#if list.failed}<p role="alert">{list.failed}</p>{/if}
	{#if list.watching}
		{@const watching = list.watching}
		<h2>Live now</h2>
		{#if watching.live.length}
			<ul class="live">
				{#each watching.live as game (game.id)}
					{@const scene = list.board(game.id)}
					<li>
						{#if scene}
							<BoardGlance {scene} {look} px={GLANCE_PX} />
						{:else}
							<div class="no-board" style:width="{GLANCE_PX}px" style:height="{GLANCE_PX}px"></div>
						{/if}
						<div class="about">
							<p>
								<Name player={game.black} link />{#if game.ratings}&nbsp;<span class="quiet">{rating(game.ratings.black.before)}</span>{/if}
								<span class="quiet">vs</span>
								<Name player={game.white} link />{#if game.ratings}&nbsp;<span class="quiet">{rating(game.ratings.white.before)}</span>{/if}
							</p>
							<p class="quiet">Size {game.size} · {game.played === 0 ? 'no moves yet' : `move ${game.played}`}</p>
							<a class="button primary" href="/game/{game.id}">Watch</a>
						</div>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="quiet">No games are being played right now. <a href="/">Play one</a>.</p>
		{/if}

		<h2>Finished lately</h2>
		{#if watching.finished.length}
			<ul class="finished">
				{#each watching.finished as game (game.id)}
					<li>
						<span>
							<Name player={game.black} link /> <span class="quiet">vs</span> <Name player={game.white} link />
							<span class="quiet">· size {game.size} ·</span>
							{ending(game.result, { B: game.black.name, W: game.white.name })}
						</span>
						<a href="/analysis?game={game.id}">Review</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="quiet">No games have finished in the last day.</p>
		{/if}
	{:else if !list.failed}
		<p>Loading…</p>
	{/if}
</div>

<style>
	.watch {
		max-width: 44rem;
		margin-inline: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	h1,
	h2,
	p {
		margin: 0;
	}

	h1 {
		font-size: 2rem;
	}

	h2 {
		margin-top: var(--space-3);
		font-size: 1.25rem;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.live {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
		gap: var(--space-3);
	}

	.live li {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-2);
		border-radius: 0.75rem;
		background: var(--panel);
	}

	.no-board {
		flex: none;
		border-radius: 0.375rem;
		background: var(--page);
	}

	.about {
		display: flex;
		flex-direction: column;
		align-items: start;
		gap: var(--space-1);
		min-width: 0;
	}

	.finished li {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		padding-block: var(--space-1);
		border-bottom: 1px solid var(--line);
	}
</style>

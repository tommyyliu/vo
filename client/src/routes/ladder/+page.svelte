<script lang="ts">
	// The ladder: everyone whose rating at a size is settled, strongest first, for each of the ladder's
	// sizes. A rating still provisional, or unsettled again by time away, isn't on it, and nothing is
	// said of it: a player's own rating is on their profile.
	//
	// There's one ladder for now, at the standard size (LADDER_SIZES). With more, on a wide screen the
	// sizes stand side by side; on a phone, one at a time, chosen by tabs, the first unless the address
	// asks for another (/ladder?size=19). Each shows its first ten, the top three
	// larger, then All to show the rest, or the top hundred when there are more than the server sends.
	// Each player's row has their cells (#lib/Cells.svelte). Your own row is outlined, as your seat is
	// at the board, and says "you" only to a screen reader.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Cells from '#lib/Cells.svelte';
	import { LADDER_SIZES } from '#lib/board/sizes.ts';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import type { Ladder } from '#lib/live/wire.ts';
	import { rating } from '#lib/words.ts';

	/** How many of a ladder show before All. */
	const FIRST = 10;
	/** How many lead a ladder, shown larger. */
	const TOP = 3;

	/** Each size's ladder, once it's come. */
	let ladders = $state.raw<Partial<Record<number, Ladder>>>({});
	/** The sizes showing all their players, not only the first ten. */
	let showingAll = $state<number[]>([]);
	/** The size a phone shows. */
	let chosen = $state(LADDER_SIZES[0]!);
	/** Why a size's ladder didn't come, by size. */
	let failed = $state<Partial<Record<number, string>>>({});

	onMount(() => {
		const asked = Number(new URLSearchParams(location.search).get('size'));
		if (LADDER_SIZES.includes(asked)) chosen = asked;
		for (const size of LADDER_SIZES) fetchLadder(size);
	});

	async function fetchLadder(size: number): Promise<void> {
		try {
			const ladder = await call<Ladder>('GET', `/ladder?size=${size}`);
			ladders = { ...ladders, [size]: ladder };
		} catch (e) {
			failed = { ...failed, [size]: e instanceof Error ? e.message : String(e) };
		}
	}

	/** Shows `size` on a phone, the address saying which. */
	function choose(size: number): void {
		chosen = size;
		goto(`?size=${size}`, { replace: true, shallow: true });
	}
</script>

<svelte:head>
	<title>Ladder · Vo</title>
</svelte:head>

<h1>Ladder</h1>

{#if LADDER_SIZES.length > 1}
	<div class="tabs" role="group" aria-label="Board size">
		{#each LADDER_SIZES as size (size)}
			<button aria-pressed={chosen === size} aria-controls="size-{size}" onclick={() => choose(size)}>Size {size}</button>
		{/each}
	</div>
{/if}

<div class="ladders" class:one={LADDER_SIZES.length === 1} style:--ladders={LADDER_SIZES.length}>
	{#each LADDER_SIZES as size (size)}
		{@const ladder = ladders[size]}
		<section id="size-{size}" class:chosen={chosen === size} aria-labelledby="size-{size}-name">
			<h2 id="size-{size}-name">Size {size}</h2>
			{#if failed[size]}
				<p role="alert">{failed[size]}</p>
			{:else if !ladder}
				<p class="quiet">Loading…</p>
			{:else if ladder.players.length === 0}
				<div class="empty">
					<p>Nobody's on it yet.</p>
					<a class="button" href="/?size={size}">Play size {size}</a>
				</div>
			{:else}
				{@const all = showingAll.includes(size)}
				<ol>
					{#each all ? ladder.players : ladder.players.slice(0, FIRST) as { player, rating: at }, rank (player.name)}
						{@const you = me.player?.name === player.name}
						<li class:top={rank < TOP} class:you>
							<span class="rank">{rank + 1}</span>
							<Cells name={player.name} size={rank < TOP ? '2.25rem' : '1.75rem'} />
							<span class="name"><Name {player} link />{#if you}<span class="visually-hidden"> (you)</span>{/if}</span>
							<span class="rating">{rating(at)}</span>
						</li>
					{/each}
				</ol>
				{@const more = ladder.count > ladder.players.length}
				{#if all || ladder.count <= FIRST}
					<p class="quiet">{ladder.count === 1 ? '1 player' : `${ladder.count} players`}</p>
				{:else}
					<button class="link" onclick={() => (showingAll = [...showingAll, size])}>
						{more ? `Top ${ladder.players.length}` : `All ${ladder.count}`}
					</button>
				{/if}
			{/if}
		</section>
	{/each}
</div>

<style>
	/* A column a size side by side, with room for each to read; on a phone, tabs and one column. One
	   ladder alone is as wide as a column of text. */
	.ladders {
		display: grid;
		grid-template-columns: repeat(var(--ladders), minmax(0, 1fr));
		gap: var(--space-5) var(--space-4);
	}

	.ladders.one {
		max-width: var(--text-width);
	}

	.tabs {
		display: none;
	}

	@media (max-width: 50rem) {
		.ladders {
			grid-template-columns: minmax(0, 1fr);
		}

		.tabs {
			display: flex;
			margin-bottom: var(--space-4);
			border-bottom: 1px solid var(--line);
		}

		.tabs button {
			flex: 1;
			min-height: 3rem;
			border-radius: 0;
			background: none;
			color: var(--ink-quiet);
			font-family: var(--display);
			font-size: 1.25rem;
			font-weight: 700;
		}

		.tabs button:hover,
		.tabs button[aria-pressed='true'] {
			color: var(--ink);
		}

		/* The chosen tab underlined, as the header's page is. */
		.tabs button[aria-pressed='true'] {
			box-shadow: inset 0 -3px 0 var(--ink);
		}

		section:not(.chosen) {
			display: none;
		}

		/* The tabs' line heads the list, when there are tabs. */
		.ladders:not(.one) ol {
			border-top: 0;
		}

		/* The tab names the size. */
		.ladders:not(.one) h2 {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}

	h1 {
		margin-bottom: var(--space-5);
	}

	h2 {
		margin-bottom: var(--space-3);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	ol {
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}

	/* A row: rank, cells, name, rating. The cells' column is as wide as the top three's, so every
	   name starts in line. */
	li {
		display: grid;
		grid-template-columns: 2rem 2.25rem minmax(0, 1fr) auto;
		column-gap: var(--space-3);
		align-items: center;
		padding: 0.6rem 0.75rem;
		border-bottom: 1px solid var(--line);
	}

	li > :global(svg) {
		justify-self: center;
	}

	.rank,
	.rating {
		font-family: var(--display);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.rank {
		color: var(--ink-quiet);
	}

	.name {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rating {
		text-align: right;
	}

	/* The top three are larger rows. */
	.top {
		padding-block: 0.8rem;
	}

	.top .rank {
		color: var(--ink);
		font-size: 1.25rem;
	}

	.top .rating {
		font-size: 1.375rem;
	}

	/* Your row, outlined in ink, as your seat is at the board. */
	.you {
		border: 2px solid var(--ink);
		border-radius: 0.75rem;
		margin-block: -1px 0;
	}

	.name :global(a) {
		text-decoration: none;
	}

	.name :global(a:hover) {
		text-decoration: underline;
	}

	/* A size nobody's on yet: says so, and offers a game at it. */
	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 1px dashed var(--line);
		border-radius: 1rem;
		font-weight: 500;
	}
</style>

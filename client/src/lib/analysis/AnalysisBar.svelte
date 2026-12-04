<script lang="ts">
	// The bar above an analysis: what's being gone over, and its file. A game's review leads back to
	// the game and says who played it, with their stones and ratings, its size and how it ended; a
	// file says its name and what it says of its game; an empty board, its size. On a wide screen the
	// file's ways (Download, Open) sit on its right, after a word that nothing is saved; on a phone
	// the page puts them last.
	import type { Snippet } from 'svelte';
	import Name from '../live/Name.svelte';
	import Stone from '../Stone.svelte';
	import { ending, rating } from '../words';
	import type { Origin } from './analysisBoard.svelte';
	import { aboutFile } from './words';

	let {
		origin,
		size,
		files
	}: {
		origin: Origin;
		/** An empty board's size. */
		size: number;
		/** Download and Open. */
		files: Snippet;
	} = $props();
</script>

<div class="bar">
	<div class="about">
		{#if origin.kind === 'game'}
			{@const { record } = origin}
			<a class="button back" href="/game/{origin.id}">← The game</a>
			<p class="players">
				{#each ['B', 'W'] as const as side, i (side)}
					{@const player = side === 'B' ? record.black : record.white}
					{@const sideRating = record.ratings && (side === 'B' ? record.ratings.black : record.ratings.white)}
					{#if i}<span class="quiet">vs</span>{/if}
					<span class="player">
						<Stone {side} />
						<strong><Name {player} link /></strong>
						{#if sideRating}<span class="quiet">{rating(sideRating.before)}</span>{/if}
					</span>
				{/each}
				<span class="quiet meta">Size {record.size} · {ending(record.result, { B: record.black.name, W: record.white.name })}</span>
			</p>
		{:else if origin.kind === 'file'}
			{@const about = aboutFile(origin.info)}
			<p><strong>{origin.name}</strong>{#if about}&nbsp;<span class="quiet">· {about}</span>{/if}</p>
		{:else}
			<p><strong>An empty board</strong> <span class="quiet">· Size {size}</span></p>
		{/if}
	</div>
	<p class="files">
		<span class="quiet">Not saved</span>
		{@render files()}
	</p>
</div>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.back {
		min-height: 2.25rem;
		padding-inline: 1rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.players {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
	}

	.player {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.players strong :global(a) {
		text-decoration: none;
	}

	.players strong :global(a:hover) {
		text-decoration: underline;
	}

	/* The game's size and how it ended: after the players on a wide screen, on a line of its own on
	   a phone. */
	.meta::before {
		content: '· ' / '';
	}

	.files {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-3);
		font-size: 0.875rem;
	}

	@media (width < 50rem) {
		.meta {
			flex-basis: 100%;
		}

		.meta::before {
			content: none;
		}

		.files {
			display: none;
		}
	}
</style>

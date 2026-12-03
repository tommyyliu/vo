<script lang="ts">
	// A player's cells (./cells.ts), drawn round in the board's land colours for the site's light or
	// dark, with the gaps between cells a board's front has. A picture beside the name, so it says
	// nothing to a screen reader.
	import { siteLook } from './board/siteLook.svelte';
	import { cellsOf } from './cells';

	let { name, size }: { name: string; /** How wide it is, as a CSS length. */ size: string } = $props();

	const round = $props.id();
	const look = siteLook();
	const cells = $derived(cellsOf(name));
</script>

<svg viewBox="0 0 1 1" style:width={size} style:height={size} aria-hidden="true">
	<!-- Made round with a mask rather than a clip path: a browser smooths a mask's edge, not a clip's. -->
	<mask id={round}><circle cx="0.5" cy="0.5" r="0.5" fill="white" /></mask>
	<g mask="url(#{round})">
		{#each cells as { corners, side }, i (i)}
			<polygon
				points={corners.map(([x, y]) => `${x},${y}`).join(' ')}
				fill={look.current[side].open}
				stroke={look.current.front.color}
				stroke-width="0.05"
			/>
		{/each}
	</g>
	<circle class="edge" cx="0.5" cy="0.5" r="0.49" />
</svg>

<style>
	svg {
		display: block;
		flex: none;
	}

	.edge {
		fill: none;
		stroke: var(--line);
		stroke-width: 0.02;
	}
</style>

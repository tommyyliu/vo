<script lang="ts">
	// A side's stone beside a name, drawn as the board draws it in the site's light or dark: its
	// colour and its rim, though a black one in the dark is ringed only faintly, so at this size it
	// reads as a stone rather than a ring. A little larger than the text beside it. A screen reader
	// hears its side.
	import { siteLook } from './board/siteLook.svelte';
	import type { Side } from './live/wire';
	import { SIDE_NAME } from './words';

	let {
		side,
		toPlay = false
	}: {
		side: Side;
		/** Whether it's this side's move: outlined in ink. */
		toPlay?: boolean;
	} = $props();

	const look = siteLook();
</script>

<svg class="stone" class:to-play={toPlay} viewBox="0 0 20 20" role="img" aria-label={SIDE_NAME[side]}>
	<circle
		class={side}
		cx="10"
		cy="10"
		r="9.25"
		fill={look.current[side].stone}
		style:--rim={look.current[side].rim}
		stroke-width="1.5"
	/>
</svg>

<style>
	svg {
		flex: none;
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 50%;
		vertical-align: -0.2em;
	}

	circle {
		stroke: var(--rim);
	}

	circle.B {
		stroke: light-dark(var(--rim), var(--line));
	}

	.to-play {
		outline: 1.5px solid var(--ink);
		outline-offset: 2px;
	}
</style>

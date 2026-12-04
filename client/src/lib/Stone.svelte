<script lang="ts">
	// A side's stone beside a name, drawn as the board draws it in the site's light or dark, with the
	// rim a look gives a stone drawn small. A little larger than the text beside it. A screen reader
	// hears its side, unless what it's in says that already.
	import { siteLook } from './board/siteLook.svelte';
	import { smallRim } from './board/looks';
	import type { Side } from './live/wire';
	import { SIDE_NAME } from './words';

	let {
		side,
		toPlay = false,
		named = true
	}: {
		side: Side;
		/** Whether it's this side's move: outlined in ink. */
		toPlay?: boolean;
		/** Whether a screen reader hears its side: not where what it's in names the side already. */
		named?: boolean;
	} = $props();

	const look = siteLook();
	const colors = $derived(look.current[side]);
</script>

<svg
	class="stone"
	class:to-play={toPlay}
	viewBox="0 0 20 20"
	role={named ? 'img' : undefined}
	aria-label={named ? SIDE_NAME[side] : undefined}
	aria-hidden={named ? undefined : 'true'}
>
	<circle cx="10" cy="10" r="9.25" fill={colors.stone} stroke={smallRim(colors)} stroke-width="1.5" />
</svg>

<style>
	svg {
		flex: none;
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 50%;
		vertical-align: -0.2em;
	}

	.to-play {
		outline: 1.5px solid var(--ink);
		outline-offset: 2px;
	}
</style>

<script lang="ts">
	// A board drawn small and still, to glance at, such as a live game on Watch. The painter's SVG at
	// a fixed size; it takes no input.
	import type { Look } from './looks';
	import { paintDead, paintLand, paintLastMove, paintStones } from './paint';
	import type { BoardScene } from './scene';

	let { scene, look, px }: { scene: BoardScene; look: Look; px: number } = $props();
	/** Starts the ids of the SVG elements this board defines, so they are unique on the page. */
	const id = $props.id();

	let layer: SVGGElement;
	// Written as markup, as the full board is: the painter makes SVG text.
	$effect(() => {
		const view = { px, id };
		layer.innerHTML = paintLand(scene, look, view) + paintStones(scene, look, view) + paintDead(scene, look, view) + paintLastMove(scene, look, view);
	});
</script>

<svg viewBox="0 0 1 1" width={px} height={px} aria-hidden="true"><g bind:this={layer}></g></svg>

<style>
	/* Its size is its own: a row it sits in can't squeeze it out of square. */
	svg {
		display: block;
		flex: none;
		border-radius: 0.375rem;
	}
</style>

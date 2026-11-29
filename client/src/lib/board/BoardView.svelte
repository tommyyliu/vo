<script lang="ts">
	// The board: the painter's SVG at whatever size the board is given. It draws a scene, or a move
	// being aimed over the scene of the board after it. Pointer input comes with the rules.
	import { onMount } from 'svelte';
	import type { Look } from './looks';
	import { paintAim, paintBoard, paintLastMove, paintRemoved } from './paint';
	import type { AimMarks, BoardScene } from './scene';

	interface Props {
		scene: BoardScene;
		look: Look;
		/** A move being aimed: the scene of the board after it, and what to mark. */
		aim?: { after: BoardScene; marks: AimMarks } | null;
	}

	let { scene, look, aim = null }: Props = $props();
	/** Starts the ids of the SVG elements this board defines, so they are unique on the page. */
	const id = $props.id();

	let host: HTMLDivElement;
	let layer: SVGGElement;
	/** The board's width on screen, which line widths are scaled to. */
	let px = $state(0);
	/** The scene last drawn. What a move removed fades out once, when its scene first appears. */
	let shown: BoardScene | null = null;

	$effect(() => {
		if (!px) return;
		const view = { px, id };
		if (aim) {
			layer.innerHTML = paintAim(aim.after, aim.marks, look, view);
			return;
		}
		const fresh = scene !== shown;
		shown = scene;
		layer.innerHTML =
			paintBoard(scene, look, view) +
			(fresh ? paintRemoved(scene, look, view) : '') +
			paintLastMove(scene, look, view);
	});

	onMount(() => {
		const resize = new ResizeObserver(() => (px = host.clientWidth));
		resize.observe(host);
		return () => resize.disconnect();
	});
</script>

<div class="board" bind:this={host} role="img" aria-label="Voronoi Go board">
	<svg viewBox="0 0 1 1" aria-hidden="true"><g bind:this={layer}></g></svg>
</div>

<style>
	.board {
		aspect-ratio: 1 / 1;
		width: 100%;
	}

	svg {
		display: block;
		width: 100%;
		height: 100%;
	}

	/* Stones a move took, drawn whole and then faded (paint.ts, paintRemoved). */
	:global(.vgo-fade) {
		animation: vgo-fade 450ms ease-in forwards;
	}

	@keyframes -global-vgo-fade {
		to {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.vgo-fade) {
			animation-duration: 1ms;
		}
	}
</style>

<script lang="ts">
	// What Voronoi Go looks like, for someone new to it: a game on a 9 board partway through, Black's
	// land on the left and White's on the right, drawn small. Drawn once the rules have come, which
	// work out the land.
	import { onMount } from 'svelte';
	import BoardGlance from './BoardGlance.svelte';
	import { loadRules } from './load';
	import { glanceScene } from './model';
	import type { Position, Stone } from './rules';
	import type { BoardScene } from './scene';
	import { komiForSize, radiusForSize } from './sizes';
	import { siteLook } from './siteLook.svelte';

	let { px }: { px: number } = $props();

	const stones = (c: 'B' | 'W', at: [number, number][]): Stone[] => at.map(([x, y]) => ({ x, y, c }));
	/** Every stone at least a stone's width from the next, as the rules have it on a 9 board. */
	const SAMPLE: Position = {
		radius: radiusForSize(9),
		komi: komiForSize(9),
		stones: [
			...stones('B', [
				[0.1, 0.12], [0.25, 0.1], [0.4, 0.13], [0.15, 0.28], [0.32, 0.3], [0.12, 0.46],
				[0.3, 0.48], [0.47, 0.38], [0.2, 0.64], [0.4, 0.62], [0.12, 0.85], [0.3, 0.85]
			]),
			...stones('W', [
				[0.62, 0.1], [0.8, 0.14], [0.9, 0.3], [0.65, 0.3], [0.75, 0.46], [0.58, 0.52],
				[0.9, 0.55], [0.62, 0.72], [0.8, 0.7], [0.52, 0.88], [0.7, 0.9], [0.9, 0.85]
			])
		],
		toMove: 'B',
		passes: 0
	};

	const look = siteLook();
	let scene = $state.raw<BoardScene | null>(null);

	onMount(() => {
		loadRules()
			.then((rules) => (scene = glanceScene(SAMPLE, rules.analyze(SAMPLE), null)))
			// Only a picture: without the rules, the square stays empty.
			.catch(() => {});
	});
</script>

{#if scene}
	<BoardGlance {scene} look={look.current} {px} />
{:else}
	<div style:width="{px}px" style:height="{px}px"></div>
{/if}

<script lang="ts">
	// What Voronoi Go looks like, for someone new to it: a game on a 9 board partway through, drawn
	// small, once the rules have come, which work out the land.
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
	/**
	 * A game partway through on a 9 board: Black built on the top left, White on the right and the
	 * bottom, a White stone sent into Black's side and a Black one into White's. Every stone at least
	 * a stone's width from the next, as the rules have it.
	 */
	const SAMPLE: Position = {
		radius: radiusForSize(9),
		komi: komiForSize(9),
		stones: [
			...stones('B', [
				[0.22, 0.2], [0.4, 0.14], [0.2, 0.42], [0.37, 0.34], [0.55, 0.28],
				[0.32, 0.6], [0.5, 0.48], [0.68, 0.16], [0.16, 0.8], [0.62, 0.4]
			]),
			...stones('W', [
				[0.82, 0.3], [0.76, 0.54], [0.6, 0.66], [0.86, 0.76], [0.42, 0.8],
				[0.66, 0.88], [0.86, 0.1], [0.12, 0.6], [0.28, 0.88]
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

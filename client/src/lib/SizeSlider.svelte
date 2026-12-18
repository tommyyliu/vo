<script lang="ts">
	// A board size, from the smallest a board can have to the largest. A range input, so the keyboard
	// and screen readers work as for any, drawn as a line with its ends and the standard size marked
	// at their true places and a stone for its knob. The stone shrinks as the board grows, as a board's stones
	// do, but never below what a finger can hold.
	import { LARGEST, SMALLEST, STANDARD_SIZE } from '#lib/board/sizes.ts';

	let {
		size = $bindable(),
		disabled = false,
		/** Called once a new size is let go of, not at every size on the way. */
		onchange
	}: { size: number; disabled?: boolean; onchange?: () => void } = $props();

	/** The stone's width in pixels: 28 on the smallest board, less as the board grows, never under 16. */
	const stone = $derived(Math.max(16, (28 * SMALLEST) / size));

	/** Where a size sits along the line, from 0 at the smallest to 1 at the largest. */
	const along = (at: number) => (at - SMALLEST) / (LARGEST - SMALLEST);
</script>

<div class="slider" style:--stone="{stone}px">
	<input type="range" min={SMALLEST} max={LARGEST} step="1" aria-label="Board size" bind:value={size} {disabled} {onchange} />
	<ol aria-hidden="true">
		{#each [SMALLEST, STANDARD_SIZE, LARGEST] as mark (mark)}
			<li style:--along={along(mark)}>{mark}</li>
		{/each}
	</ol>
</div>

<style>
	/* The knob is as wide as the largest stone whatever its size, so it travels the same line, from
	   half its width in to half its width short of the end, and the marks stay under it. */
	.slider {
		--knob: 28px;
		--height: 2.75rem;
		position: relative;
		padding-bottom: 1.25rem;
	}

	.slider:has(:disabled) {
		opacity: 0.5;
	}

	/* The line, under the marks' dots, which sit under the stone. */
	.slider::before {
		content: '';
		position: absolute;
		top: calc(var(--height) / 2 - 1px);
		right: calc(var(--knob) / 2);
		left: calc(var(--knob) / 2);
		height: 2px;
		background: var(--line);
	}

	input {
		position: relative;
		z-index: 1;
		display: block;
		width: 100%;
		height: var(--height);
		margin: 0;
		background: none;
		appearance: none;
		cursor: pointer;
	}

	input:disabled {
		cursor: default;
	}

	input:focus-visible {
		border-radius: var(--round);
	}

	input::-webkit-slider-runnable-track {
		height: 2px;
	}

	input::-moz-range-track {
		height: 2px;
		background: none;
	}

	/* The stone, drawn inside a knob of a fixed size. iOS gives every knob a drop shadow of its own
	   (WebKit's html.css), which outlined the knob's square around the stone. */
	input::-webkit-slider-thumb {
		width: var(--knob);
		height: var(--knob);
		margin-top: calc(1px - var(--knob) / 2);
		border: 0;
		background: radial-gradient(circle, var(--ink) calc(var(--stone) / 2 - 0.5px), transparent calc(var(--stone) / 2));
		box-shadow: none;
		appearance: none;
	}

	input::-moz-range-thumb {
		width: var(--knob);
		height: var(--knob);
		border: 0;
		border-radius: 0;
		background: radial-gradient(circle, var(--ink) calc(var(--stone) / 2 - 0.5px), transparent calc(var(--stone) / 2));
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Each mark a dot on the line, its size under it. */
	li {
		position: absolute;
		top: 0;
		bottom: 0;
		left: calc(var(--knob) / 2 + var(--along) * (100% - var(--knob)));
		display: flex;
		align-items: flex-end;
		color: var(--ink-quiet);
		font-size: 0.875rem;
		line-height: 1;
		transform: translateX(-50%);
	}

	li::before {
		content: '';
		position: absolute;
		top: calc(var(--height) / 2 - 2.5px);
		left: calc(50% - 2.5px);
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--ink-quiet);
	}
</style>

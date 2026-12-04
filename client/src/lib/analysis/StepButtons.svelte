<script lang="ts">
	// Back and forward, for a phone, where there are no keys: pressed, a move back or on; held, all
	// the way to the start or the end. Letting go of a hold doesn't step as well.

	let {
		onstep,
		onheld
	}: {
		/** A move back, or on. */
		onstep: (forward: boolean) => void;
		/** All the way back to the start, or on to the end. */
		onheld: (forward: boolean) => void;
	} = $props();

	/** How long a button is held to go all the way. */
	const HOLD_MS = 500;

	let holding: ReturnType<typeof setTimeout> | undefined;
	/** Whether the press now ending was a hold, so its click doesn't step as well. */
	let held = false;

	function press(forward: boolean): void {
		held = false;
		holding = setTimeout(() => {
			held = true;
			onheld(forward);
		}, HOLD_MS);
	}

	function letGo(): void {
		clearTimeout(holding);
	}

	/** Clicked, by a press or the keyboard: a step, unless it was held. */
	function click(forward: boolean): void {
		if (held) {
			held = false;
			return;
		}
		onstep(forward);
	}
</script>

<div class="steps">
	{#each [false, true] as forward (forward)}
		<button
			aria-label={forward ? 'On a move' : 'Back a move'}
			onpointerdown={() => press(forward)}
			onpointerup={letGo}
			onpointerleave={letGo}
			onpointercancel={letGo}
			onclick={() => click(forward)}
			oncontextmenu={(event) => event.preventDefault()}>{forward ? '›' : '‹'}</button
		>
	{/each}
</div>

<style>
	.steps {
		display: flex;
		gap: var(--space-2);
	}

	button {
		width: 3rem;
		height: 3rem;
		padding: 0;
		font-size: 1.5rem;
		touch-action: manipulation;
		user-select: none;
	}
</style>

<script lang="ts">
	// A finished game, gone over where it was played: back and forward through its moves, by the
	// buttons or the arrow keys (Home and End for the start and the end), with the move shown. The
	// same once any game is over, online, against the bot or on one device. The page keeps which move
	// is shown, since it draws the board from it; this only asks for another.
	import StepButtons from '#lib/analysis/StepButtons.svelte';

	let {
		showing,
		played,
		onstep
	}: {
		/** How many of the game's moves are shown. */
		showing: number;
		/** How many moves the game has, passes too. */
		played: number;
		/** Show the game after this many moves: the page keeps it within the game. */
		onstep: (moves: number) => void;
	} = $props();

	function onkeydown(event: KeyboardEvent): void {
		// Typing, as in a game's chat, keeps its keys.
		if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
		const steps: Record<string, number> = { ArrowLeft: showing - 1, ArrowRight: showing + 1, Home: 0, End: played };
		const to = steps[event.key];
		if (to === undefined) return;
		event.preventDefault();
		onstep(to);
	}
</script>

<svelte:window {onkeydown} />

<div class="record">
	<StepButtons onstep={(forward) => onstep(showing + (forward ? 1 : -1))} onheld={(forward) => onstep(forward ? played : 0)} />
	<p>{showing === 0 ? 'The start' : `Move ${showing}`} <span class="quiet">of {played}</span></p>
</div>

<style>
	.record {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.record p {
		margin: 0;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.quiet {
		color: var(--ink-quiet);
		font-weight: 400;
	}
</style>

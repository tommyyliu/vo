<script lang="ts">
	// A rematch, asked for away from the game's own page, as from its review's bar: Rematch, then
	// what came of it in a line. The other player asking shows as their asking, with Accept and
	// Decline; this player's own, with Cancel. A rematch that starts takes the page to it, as the
	// game's page does (LiveGame's `rematchStarted`).
	import type { LiveGame } from './liveGame.svelte';

	let { game }: { game: LiveGame } = $props();

	const you = $derived(game.players?.you ?? null);
	const opponent = $derived(you && game.players ? game.players[you === 'B' ? 'W' : 'B'].name : '');
	const rematch = $derived(game.rematch);
</script>

{#if you && game.result}
	<div class="rematch">
		{#if !rematch}
			<button onclick={() => game.askRematch()}>Rematch</button>
		{:else if rematch.state === 'asked' && rematch.by !== you}
			<span>{opponent} asks for a rematch.</span>
			<button class="primary" onclick={() => game.askRematch()}>Accept</button>
			<button onclick={() => game.noRematch()}>Decline</button>
		{:else if rematch.state === 'asked'}
			<span class="quiet">Rematch asked</span>
			<button class="plain" onclick={() => game.noRematch()}>Cancel</button>
		{:else}
			<a href="/game/{rematch.game}">The rematch</a>
		{/if}
	</div>
{/if}

<style>
	.rematch {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		font-size: 0.875rem;
		font-weight: 600;
	}

	.rematch button {
		min-height: 2.25rem;
		padding-inline: 1rem;
		font-size: 0.875rem;
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

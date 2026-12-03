<script lang="ts">
	// Something that waits on a player's word, such as an undo asked for, or warns before they give
	// it, such as a pass that would end the game: outlined, so it stands out from the news round it.
	// Its words first, then any buttons.
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="decision">{@render children()}</div>

<style>
	.decision {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 2px solid var(--ink);
		border-radius: 0.9rem;
		font-weight: 600;
	}

	.decision :global(p) {
		margin: 0;
	}
</style>

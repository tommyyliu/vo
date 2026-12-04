<script lang="ts">
	// Whom this board follows in a review, and the way back to them: "Following maple" while it
	// does; once it's stepped away, Back to maple, and New review from here, which keeps what's on the
	// board as a review of this player's own. "You lead" to whoever does, and to the host, while they
	// don't, Take the lead. With nobody leading, as when the host has gone, the room says so, and
	// New review from here carries on.
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room }: { room: ReviewRoom } = $props();

	const leader = $derived(room.here.leader);
</script>

<div class="status" role="status">
	{#if room.deleted}
		<p>This review was deleted. What's on your board stays here, unsaved.</p>
	{:else if room.leading}
		<p><strong>You lead</strong></p>
	{:else if leader}
		{#if room.following}
			<p class="quiet">Following {leader}</p>
		{:else}
			<button class="primary" onclick={() => room.backToLeader()}>Back to {leader}</button>
			{#if room.you}<button onclick={() => room.newReviewFromHere()}>New review from here</button>{/if}
		{/if}
		{#if room.hosting}<button class="plain" onclick={() => room.takeLead()}>Take the lead</button>{/if}
	{:else}
		<p class="quiet">{room.host?.name} has left.</p>
		{#if room.you}<button onclick={() => room.newReviewFromHere()}>New review from here</button>{/if}
	{/if}
</div>

<style>
	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		min-height: 2.75rem;
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
		font-weight: 600;
	}
</style>

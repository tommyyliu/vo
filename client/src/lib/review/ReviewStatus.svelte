<script lang="ts">
	// Who leads a review, and what this page's player can do about it. "You lead" to whoever does.
	// To anyone else, "maple leads", with Ask to show something, which asks to be handed the lead;
	// Take the lead for the host; and New review from here, which takes the review as it stands into
	// one of their own. With nobody leading, as when the host has gone, the room says so, and New
	// review from here carries on. Whoever leads, and the host, see each asking, with Hand the lead.
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room }: { room: ReviewRoom } = $props();

	const leader = $derived(room.here.leader);
</script>

<div class="status" role="status">
	{#if room.deleted}
		<p>This review was deleted.</p>
	{:else}
		<div class="line">
			{#if room.leading}
				<p><strong>You lead</strong></p>
			{:else if leader}
				<p class="quiet">{leader} leads</p>
				{#if room.you}
					{#if room.asked}
						<span class="quiet">Asked</span>
					{:else}
						<button onclick={() => room.askToShow()}>Ask to show something</button>
					{/if}
				{/if}
				{#if room.hosting}<button class="plain" onclick={() => room.takeLead()}>Take the lead</button>{/if}
			{:else}
				<p class="quiet">{room.host?.name} has left.</p>
			{/if}
			{#if room.you && !room.leading}<button class="plain" onclick={() => room.newReviewFromHere()}>New review from here</button>{/if}
		</div>
		{#each room.asking as name (name)}
			<div class="line asking">
				<p>{name} wants to show something.</p>
				<button class="primary" onclick={() => room.handLead(name)}>Hand the lead</button>
				<button class="plain" onclick={() => room.notNow(name)}>Not now</button>
			</div>
		{/each}
	{/if}
</div>

<style>
	.status {
		display: grid;
		gap: var(--space-2);
		min-height: 2.75rem;
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
		font-weight: 600;
	}

	.asking p {
		font-weight: 600;
	}
</style>

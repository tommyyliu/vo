<script lang="ts">
	// Who leads a review, and what this page's player can do about it, on one line that's there
	// whoever leads, so nothing moves when the lead does. To whoever leads, "You lead", with the
	// board's own Pass, Delete from here and Note beside it. To anyone else, "maple leads", with Ask
	// to show something, which asks to be handed the lead, and Take the lead for the host. With nobody
	// leading, as when the host has gone, the room says so. Whoever leads, and the host, see each
	// asking under it, with Hand the lead.
	import type { Snippet } from 'svelte';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let {
		room,
		actions
	}: {
		room: ReviewRoom;
		/** The board's own Pass, Delete from here and Note, while this page leads. */
		actions: Snippet | null;
	} = $props();

	const leader = $derived(room.liveLeader);
</script>

<div class="status" role="status">
	{#if room.deleted}
		<p>This review was deleted.</p>
	{:else}
		<div class="line">
			{#if room.leading}
				<p><strong>You lead</strong></p>
				{@render actions?.()}
			{:else}
				{#if room.exploring}
					<p><strong>Exploring</strong></p>
					{#if leader}
						<button onclick={() => room.followLive()}>Back to live</button>
					{:else if !room.hostPresent}
						<p class="quiet">{room.host?.name} has left.</p>
					{/if}
				{:else}
					<p class="quiet">{leader} leads</p>
					<button onclick={() => room.explore()}>Explore</button>
				{/if}
				{#if leader && room.you}
					{#if room.asked}
						<span class="quiet">Asked</span>
					{:else}
						<button onclick={() => room.askToShow()}>Ask to show something</button>
					{/if}
				{/if}
				{#if room.hosting}<button class="plain" onclick={() => room.takeLead()}>Take the lead</button>{/if}
			{/if}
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
	}

	.line {
		min-height: 2.25rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
		font-weight: 600;
	}

	/* Small enough to share a phone's line with who leads. */
	.line button {
		min-height: 2.25rem;
		padding-inline: 0.9rem;
		font-size: 0.875rem;
	}

	.asking p {
		font-weight: 600;
	}
</style>

<script lang="ts">
	// A review's chat: its game's chat carried on, then what's said in the review, each line after
	// the move the review was on. Whoever leads can press that move to take everyone there; to anyone
	// else it's only a number. A line can also be a link: someone started a review of their own from
	// here.
	import Chat from '../live/Chat.svelte';
	import Name from '../live/Name.svelte';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room, onjoin }: { room: ReviewRoom; onjoin: () => void } = $props();
</script>

<section class="boxed" aria-labelledby="review-chat">
	<h3 id="review-chat">Chat</h3>
	<Chat lines={room.chat} named={!!room.you} connected={room.connected} onsay={(text) => room.say(text)} {onjoin}>
		{#snippet line(remark)}
			{#if room.leading}
				<button class="at link" title="Go to move {remark.moves}" onclick={() => room.goTo(remark)}>{remark.moves}</button>
			{:else}
				<span class="at">{remark.moves}</span>
			{/if}
			<strong><Name player={remark.by} /></strong>
			{#if remark.what.kind === 'said'}
				{remark.what.text}
			{:else}
				<span class="quiet">started</span> <a href="/review/{remark.what.review}">a new review from here</a>
			{/if}
		{/snippet}
	</Chat>
</section>

<style>
	h3 {
		margin: 0 0 var(--space-2);
		font: 700 1.25rem/1.2 var(--display);
	}

	/* The move it was said at, quiet, so the words lead. */
	.at {
		display: inline-block;
		min-width: 3ch;
		margin-right: var(--space-1);
		color: var(--ink-quiet);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		text-align: left;
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

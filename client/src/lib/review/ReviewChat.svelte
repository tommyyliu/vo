<script lang="ts">
	// A review's chat: its game's chat carried on, then what's said in the review, each line after
	// the move the review was on, named where it changes from the line before. Whoever leads can press
	// that move to take everyone there; to anyone else it's only a number. A line can also be a link:
	// someone started a review of their own from here. It takes whatever height the room leaves it.
	import Chat from '../live/Chat.svelte';
	import Name from '../live/Name.svelte';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room, onjoin }: { room: ReviewRoom; onjoin: () => void } = $props();
</script>

<div class="review-chat">
	<Chat lines={room.chat} named={!!room.you} connected={room.connected} onsay={(text) => room.say(text)} {onjoin} fill>
		{#snippet line(remark, index)}
			{#if index > 0 && room.chat[index - 1].moves === remark.moves}
				<span class="at"></span>
			{:else if room.leading}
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
</div>

<style>
	.review-chat {
		/* The column the moves the lines were said at take. */
		--moves: 2rem;
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		padding-top: var(--space-3);
		border-top: 1px solid var(--line);
	}

	/* A line that wraps carries on past the moves' column. */
	.review-chat :global(li) {
		padding-left: var(--moves);
		text-indent: calc(-1 * var(--moves));
	}

	/* The move it was said at, quiet, so the words lead. */
	.at {
		display: inline-block;
		width: var(--moves);
		text-indent: 0;
		color: var(--ink-quiet);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		text-align: left;
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

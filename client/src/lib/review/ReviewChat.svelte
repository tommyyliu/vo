<script lang="ts">
	// A review's chat: its game's chat carried on, then what's said in the review, each line after
	// the position the review was on, numbered as the analysis page's headings are, where it changes
	// from the line before; a line tried is numbered in italics. Whoever leads can press that number
	// to take everyone there. In Explore the same press only moves this page. A line can also be a link:
	// someone started a review of their own from here. It takes whatever height the room leaves it.
	import Chat from '../live/Chat.svelte';
	import Name from '../live/Name.svelte';
	import type { ReviewRoom } from './reviewRoom.svelte';
	import type { Remark } from '../live/wire';
	import { saidAt } from '../words';

	/** Whether two lines were said at the same node. */
	const sameNode = (a: Remark, b: Remark) => a.at.length === b.at.length && a.at.every((step, i) => step === b.at[i]);
	/** Whether a line was said off the line played: its way there takes a variation. */
	const offLine = (remark: Remark) => remark.at.some((step) => step > 0);

	let { room, onjoin }: { room: ReviewRoom; onjoin: () => void } = $props();
</script>

<div class="review-chat">
	<Chat lines={room.chat} named={!!room.you} connected={room.connected} onsay={(text) => room.say(text)} {onjoin} fill>
		{#snippet line(remark, index)}
			{@const tried = offLine(remark)}
			{@const at = saidAt(remark.moves, tried)}
			{#if index > 0 && sameNode(room.chat[index - 1], remark)}
				<span class="at"></span>
			{:else if room.leading || room.exploring}
				<button class="at link" class:tried title="{at.words}: go there" onclick={() => room.goTo(remark)}>{at.mark}</button>
			{:else}
				<span class="at" class:tried title={at.words}>{at.mark}</span>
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
		--moves: 2.5rem;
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

	.at.tried {
		font-style: italic;
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

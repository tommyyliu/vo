<script lang="ts">
	// A game's chat, as one page sees it. While the game goes on, the players see only what the
	// players said and the watchers only what the watchers said; once it's over, everything. The
	// server decides what's sent here (server/src/rooms/chat.rs); this shows it, each message after
	// the move it was said after.
	import Chat from './Chat.svelte';
	import Name from './Name.svelte';
	import type { Said } from './wire';
	import { saidAt } from '../words';

	let {
		chat,
		over,
		named,
		connected,
		onsay,
		onjoin
	}: {
		/** What's been said that this page sees, in the order it was said. */
		chat: readonly Said[];
		over: boolean;
		/** Whether this browser plays as someone, so has a name to talk under. */
		named: boolean;
		connected: boolean;
		onsay: (text: string) => void;
		/** Gives this browser a name, as a guest, so it can talk. */
		onjoin: () => void;
	} = $props();
</script>

<div class="game-chat">
	<Chat lines={chat} {named} {connected} {onsay} {onjoin}>
		{#snippet line(said)}
			{@const at = saidAt(said.afterMoves)}
			<span class="at" title={at.words}>{at.mark}</span>
			<strong><Name player={said.by} /></strong>{#if over && !said.side}<span class="watching"> watching</span>{/if}:
			{said.text}
		{/snippet}
	</Chat>
</div>

<style>
	.game-chat {
		margin-top: var(--space-4);
	}

	/* The move it was said after, quiet, so the words lead. */
	.at {
		display: inline-block;
		min-width: 3ch;
		margin-right: var(--space-1);
		color: var(--ink-quiet);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
	}

	.watching {
		color: var(--ink-quiet);
		font-size: 0.85rem;
	}
</style>

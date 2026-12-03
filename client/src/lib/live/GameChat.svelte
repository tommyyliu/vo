<script lang="ts">
	// A game's chat, as one page sees it. While the game goes on, the players see only what the
	// players said and the watchers only what the watchers said; once it's over, everything. The
	// server decides what's sent here (server/src/rooms/chat.rs); this shows it.
	import { tick } from 'svelte';
	import Name from './Name.svelte';
	import type { Said } from './wire';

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

	/** The most a message may say, in characters: the server's LONGEST, in server/src/rooms/chat.rs. */
	const LONGEST = 500;

	let text = $state('');
	let list = $state<HTMLOListElement>();

	// Each new message is scrolled to, as a chat does: this runs again whenever the count changes.
	$effect(() => {
		const count = chat.length;
		if (count > 0) tick().then(() => list?.lastElementChild?.scrollIntoView({ block: 'nearest' }));
	});

	function send(event: SubmitEvent): void {
		event.preventDefault();
		if (!text.trim()) return;
		onsay(text);
		text = '';
	}
</script>

<section class="chat" aria-label="Chat">
	{#if chat.length > 0}
		<ol bind:this={list}>
			{#each chat as said, index (index)}
				<li>
					<span class="at" title="After move {said.afterMoves}">{said.afterMoves}</span>
					<strong><Name player={said.by} /></strong>{#if over && !said.side}<span class="watching"> watching</span>{/if}:
					{said.text}
				</li>
			{/each}
		</ol>
	{/if}
	{#if named}
		<form onsubmit={send}>
			<input bind:value={text} maxlength={LONGEST} placeholder="Say something" aria-label="Message" disabled={!connected} />
			<button disabled={!connected || !text.trim()}>Send</button>
		</form>
	{:else}
		<p><button onclick={onjoin}>Join the chat as a guest</button></p>
	{/if}
</section>

<style>
	.chat {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}

	ol {
		max-height: 16rem;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	li {
		padding: 0.15rem 0;
		overflow-wrap: anywhere;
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

	form {
		display: flex;
		gap: var(--space-2);
	}

	input {
		flex: 1;
	}
</style>

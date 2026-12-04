<script lang="ts" generics="Line">
	// A chat, as a game or a review has one: what's been said, each line as the page draws it, newest
	// last and scrolled to, and a box to say something in. A page with nobody to talk as is offered a
	// name first, as a guest.
	import { tick, type Snippet } from 'svelte';

	let {
		lines,
		line,
		named,
		connected,
		onsay,
		onjoin
	}: {
		/** What's been said, in the order it was said. */
		lines: readonly Line[];
		/** How one line is drawn. */
		line: Snippet<[Line]>;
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

	// Each new line is scrolled to, as a chat does: this runs again whenever the count changes.
	$effect(() => {
		const count = lines.length;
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
	{#if lines.length > 0}
		<ol bind:this={list}>
			{#each lines as said, index (index)}
				<li>{@render line(said)}</li>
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

	p {
		margin: 0;
	}

	form {
		display: flex;
		gap: var(--space-2);
	}

	input {
		flex: 1;
	}
</style>

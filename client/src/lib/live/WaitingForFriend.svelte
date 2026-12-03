<script lang="ts">
	// Waiting on Play for a friend to accept a link: the link to send, with Copy, how long it's been,
	// and Cancel. The link can be accepted only while this is open: it waits on a socket that offers
	// the link, offering it again each time it connects, and if someone accepted it while the socket
	// was down, the server says so straight away. When the friend accepts, it goes to the game.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { cancelChallenge } from './challenges';
	import { chime } from './chime';
	import { liveSocket } from './socket';
	import type { Notice } from './wire';

	let {
		/** The link's id. */
		link,
		/** Called once the link is cancelled. */
		cancelled
	}: { link: string; cancelled: () => void } = $props();

	const address = $derived(`${page.url.origin}/c/${link}`);
	/** The clipboard is there only on a secure page, which a phone on the local network isn't. */
	const canCopy = !!navigator.clipboard;

	/** When this page started waiting: a reload starts the count again. */
	const since = Date.now();
	let now = $state(Date.now());
	let copied = $state(false);
	let busy = $state(false);
	let error = $state('');

	onMount(() => {
		const ticking = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(ticking);
	});

	$effect(() => {
		const socket = liveSocket<Notice, never>(`/ws/link/${link}`, {
			onmessage: (notice) => {
				if (document.hidden) chime();
				goto(`/game/${notice.game}`, { replace: true });
			}
		});
		return () => socket.close();
	});

	/** How long this page has waited, as minutes and seconds. */
	const waited = $derived.by(() => {
		const seconds = Math.floor((now - since) / 1000);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	});

	async function copy(): Promise<void> {
		await navigator.clipboard.writeText(address);
		copied = true;
	}

	async function cancel(): Promise<void> {
		busy = true;
		error = '';
		try {
			await cancelChallenge(link);
			cancelled();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			busy = false;
		}
	}
</script>

<div class="waiting">
	<!-- The time stays with its dot, and the dot with the word before it, when the heading wraps. -->
	<h2>Waiting for your friend&nbsp;<span class="nowrap">· {waited}</span></h2>
	<div class="send">
		<input readonly aria-label="Link" value={address} onfocus={(e) => e.currentTarget.select()} />
		{#if canCopy}<button class="primary" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button>{/if}
	</div>
	<button onclick={cancel} disabled={busy}>Cancel</button>
	{#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
	.nowrap {
		white-space: nowrap;
	}

	/* Outlined in ink, as what this page is doing now. */
	.waiting {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 2px solid var(--ink);
		border-radius: 1.25rem;
	}

	h2 {
		margin: 0;
		font-size: 1.25rem;
		font-variant-numeric: tabular-nums;
	}

	.send {
		display: flex;
		gap: var(--space-2);
		align-self: stretch;
	}

	.send input {
		flex: 1;
		min-width: 0;
	}

	p {
		margin: 0;
	}
</style>

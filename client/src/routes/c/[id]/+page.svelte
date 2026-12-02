<script lang="ts">
	// A challenge's page, the link a friend is sent. Its maker waits here until someone accepts it,
	// and the link can be accepted only while they do. Anyone else sees who's asking, and can
	// accept. Once accepted, it leads to the game.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import {
		acceptChallenge,
		cancelChallenge,
		getChallenge,
		type Challenge
	} from '#lib/live/challenges.ts';
	import Name from '#lib/live/Name.svelte';
	import { chime } from '#lib/live/chime.ts';
	import { liveSocket } from '#lib/live/socket.ts';
	import type { Notice } from '#lib/live/wire.ts';
	import { SIDE_NAME } from '#lib/words.ts';

	const id = page.params.id ?? '';
	const link = `${page.url.origin}/c/${id}`;
	/** The clipboard is there only on a secure page, which a phone on the local network isn't. */
	const canCopy = !!navigator.clipboard;

	let challenge = $state.raw<Challenge | null>(null);
	let busy = $state(false);
	let copied = $state(false);
	let error = $state('');

	onMount(load);

	// The maker waits on a socket that offers the link: while it's connected, the link can be
	// accepted. Each time it connects it offers the link again, and if someone accepted it
	// while the socket was down, the server says so straight away.
	$effect(() => {
		if (!challenge?.yours || challenge.status !== 'open') return;
		const socket = liveSocket<Notice, never>(`/ws/link/${id}`, {
			onmessage: (notice) => {
				if (document.hidden) chime();
				toGame(notice.game);
			}
		});
		return () => socket.close();
	});

	/** Looks the challenge up and shows it, or goes to its game if it was accepted. */
	async function load(): Promise<void> {
		try {
			const shown = await getChallenge(id);
			if (shown.game !== null) toGame(shown.game);
			else challenge = shown;
		} catch (e) {
			fail(e);
		}
	}

	function toGame(game: number): void {
		goto(`/game/${game}`, { replaceState: true });
	}

	function fail(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
		busy = false;
	}

	async function accept(): Promise<void> {
		busy = true;
		error = '';
		try {
			const { game } = await acceptChallenge(id);
			toGame(game);
		} catch (e) {
			fail(e);
		}
	}

	async function cancel(): Promise<void> {
		busy = true;
		error = '';
		try {
			await cancelChallenge(id);
			if (challenge) challenge = { ...challenge, status: 'cancelled' };
			busy = false;
		} catch (e) {
			fail(e);
		}
	}

	async function copy(): Promise<void> {
		await navigator.clipboard.writeText(link);
		copied = true;
	}

	/** Who plays what, as `who` sees it: the challenger, or whoever might accept. */
	function sides(shown: Challenge, who: 'challenger' | 'friend'): string {
		if (shown.color === 'random') return 'Colours are drawn at random when the game starts.';
		const side = who === 'challenger' ? shown.color : shown.color === 'B' ? 'W' : 'B';
		return `You play ${SIDE_NAME[side]}.`;
	}
</script>

<svelte:head>
	<title>A challenge · Vo</title>
</svelte:head>

<div class="narrow">
	<h1>A challenge</h1>

	{#if challenge === null}
		{#if !error}<p>Loading…</p>{/if}
	{:else if challenge.status === 'cancelled'}
		<p>This challenge was cancelled. <a href="/">Make one of your own</a></p>
	{:else if challenge.yours}
		<p>Send this link to a friend:</p>
		<div class="actions">
			<input class="link" readonly value={link} onfocus={(e) => e.currentTarget.select()} />
			{#if canCopy}
				<button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button>
			{/if}
		</div>
		<p>A casual game, on a board {challenge.size} stones across. {sides(challenge, 'challenger')}</p>
		<p>Waiting for your friend… <button onclick={cancel} disabled={busy}>Cancel</button></p>
		<p>Keep this page open: your friend can accept only while it is.</p>
	{:else}
		<p>
			<strong><Name player={challenge.challenger} /></strong> invites you to a game on a board {challenge.size} stones
			across. A casual game. {sides(challenge, 'friend')}
		</p>
		<p><button class="primary" onclick={accept} disabled={busy}>Accept</button></p>
	{/if}
	{#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
	.link {
		flex: 1;
		min-width: 0;
	}
</style>

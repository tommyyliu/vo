<script lang="ts">
	// The front door, one click from a game. Above a line, what every way of playing shares: the board
	// size, and the time. Below it the ways: online with whoever's around, the one to press first;
	// then against the bot at a level, and with a friend sent a link or at this screen. Nobody chooses
	// a side: it's drawn when the game starts. A game with a friend is casual; online, an account
	// chooses a rated game or a casual one (see PlayOnline). The size starts at 9, unless the address
	// asks for another (/?size=19), as the ladder's offer of a game at its size does.
	//
	// A link's maker waits for their friend here, in place of the ways to play, the address saying
	// which link (/?link=…) so a reload keeps waiting. A link found closed when it was opened brings
	// its friend here, told once that its maker isn't waiting any more (`page.state.gone`).
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import SizeSlider from '#lib/SizeSlider.svelte';
	import { sizeAsked } from '#lib/board/sizes.ts';
	import { LEVEL_NAME, LEVELS } from '#lib/bot/levels.ts';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import WaitingForFriend from '#lib/live/WaitingForFriend.svelte';
	import { primeChime } from '#lib/live/chime.ts';
	import { getChallenge, makeChallenge } from '#lib/live/challenges.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import { STANDARD_CLOCK } from '#lib/words.ts';

	let size = $state(9);
	let making = $state(false);
	/** Whether Play online is searching: the size it searches for can't change meanwhile. */
	let searching = $state(false);
	/** The link this page waits on for a friend, while it does. */
	let link = $state<string | null>(null);
	/** Whether the notice of a closed link was closed. */
	let noticeClosed = $state(false);
	let error = $state('');

	// The page is prerendered, so the address is read once it's open: the size it asks for, and a
	// link to wait on.
	onMount(() => {
		const address = new URLSearchParams(location.search);
		size = sizeAsked(address, size);
		const asked = address.get('link');
		if (asked) resume(asked);
	});

	/** Waits again on a link of this player's that's still open, as after a reload. */
	async function resume(id: string): Promise<void> {
		try {
			const challenge = await getChallenge(id);
			if (challenge.game !== null) await goto(`/game/${challenge.game}`, { replace: true });
			else if (challenge.yours && challenge.status !== 'cancelled') {
				size = challenge.size;
				link = id;
			} else stopWaiting();
		} catch {
			// Not a link of anyone's: there's nothing to wait on.
			stopWaiting();
		}
	}

	async function playAFriend(): Promise<void> {
		making = true;
		error = '';
		// Readied by this press, for when the friend accepts while the tab is hidden.
		primeChime();
		try {
			const { id } = await makeChallenge(size);
			link = id;
			await goto(`/?link=${id}`, { replace: true, shallow: true });
		} catch (e) {
			show(e);
		}
		making = false;
	}

	function stopWaiting(): void {
		link = null;
		goto('/', { replace: true, shallow: true });
	}

	/** Shows what went wrong. */
	function show(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
	}
</script>

<svelte:head>
	<title>Vo · Voronoi Go</title>
</svelte:head>

{#if page.state.gone && !noticeClosed}
	<div class="notice" role="status">
		<p><strong>{page.state.gone} isn't waiting any more.</strong> Ask for a new link, or play someone here.</p>
		<button class="plain" aria-label="Close" onclick={() => (noticeClosed = true)}>×</button>
	</div>
{/if}

<div class="start">
	<h1 class="visually-hidden">Play</h1>

	<div class="shared">
		<!-- The slider says the size to a screen reader. -->
		<p class="size" aria-hidden="true">Size {size}</p>
		<SizeSlider bind:size disabled={searching || link !== null} />
		<p class="quiet">{STANDARD_CLOCK}</p>
	</div>

	{#if link}
		<WaitingForFriend {link} cancelled={stopWaiting} />
	<!-- Once it's known who this browser plays as, so the lobby isn't joined twice over. -->
	{:else if me.known}
		<PlayOnline {size} bind:searching>
			<div class="ways">
				<span class="quiet">Play a bot</span>
				<span class="options">
					{#each LEVELS as level (level)}
						<a href="/play/bot?level={level}&size={size}">{LEVEL_NAME[level]}</a>
					{/each}
				</span>
				<span class="quiet">Play a friend</span>
				<span class="options">
					<button class="link" onclick={playAFriend} disabled={making}>Send a link</button>
					<a href="/play/local?size={size}">Same device</a>
				</span>
			</div>
		</PlayOnline>
	{/if}

	{#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
	/* A word on how the page was come to, across the top, until it's closed. */
	.notice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		border-radius: 1rem;
		background: var(--panel);
		color: var(--ink-quiet);
	}

	.notice p {
		margin: 0;
	}

	.notice strong {
		color: var(--ink);
	}

	.notice button {
		width: 2.5rem;
		padding: 0;
		font-size: 1.25rem;
	}

	/* One column, every row as wide as the next, in the middle of the page. */
	.start {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: min(100%, var(--text-width));
		margin: clamp(var(--space-4), 10vh, 6rem) auto 0;
	}

	/* What every way of playing shares, set off from the ways by a line. */
	.shared {
		padding-bottom: var(--space-4);
		border-bottom: 1px solid var(--line);
	}

	.size {
		margin: 0 0 var(--space-2);
		font: 700 clamp(3.5rem, 2rem + 6vw, 4.5rem) / 1 var(--display);
		letter-spacing: -0.04em;
	}

	.quiet {
		margin: var(--space-2) 0 0;
		color: var(--ink-quiet);
	}

	/* Each other way to play: its name, then the games it starts. */
	.ways {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: var(--space-3) var(--space-5);
	}

	.ways .quiet {
		margin: 0;
	}

	.options {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		font-weight: 500;
	}
</style>

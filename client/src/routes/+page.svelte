<script lang="ts">
	// The front door, one click from a game. Above a line, what every way of playing shares: the board
	// size, and the time. Below it the ways: online with whoever's around, the one to press first;
	// then against the bot at a level, and with a friend sent a link or at this screen. Nobody chooses
	// a side: it's drawn when the game starts. A game with a friend is casual; online, an account
	// chooses a rated game or a casual one (see PlayOnline). The size starts at 9, unless the address
	// asks for another (/?size=19), as the ladder's offer of a game at its size does.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import SizeSlider from '#lib/SizeSlider.svelte';
	import { sizeAsked } from '#lib/board/sizes.ts';
	import { LEVEL_NAME, LEVELS } from '#lib/bot/levels.ts';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import { primeChime } from '#lib/live/chime.ts';
	import { makeChallenge } from '#lib/live/challenges.ts';
	import { me } from '#lib/live/me.svelte.ts';

	let size = $state(9);
	// The page is prerendered, so the address is read once it's open.
	onMount(() => (size = sizeAsked(new URLSearchParams(location.search), size)));
	let making = $state(false);
	/** Whether Play online is searching: the size it searches for can't change meanwhile. */
	let searching = $state(false);
	let error = $state('');

	async function playAFriend(): Promise<void> {
		making = true;
		error = '';
		// Readied by this press, for when the friend accepts while the link's tab is hidden.
		primeChime();
		try {
			const { id } = await makeChallenge(size);
			await goto(`/c/${id}`);
		} catch (e) {
			show(e);
			making = false;
		}
	}

	/** Shows what went wrong. */
	function show(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
	}
</script>

<svelte:head>
	<title>Vo · Voronoi Go</title>
</svelte:head>

<div class="start">
	<h1 class="visually-hidden">Play</h1>

	<div class="shared">
		<!-- The slider says the size to a screen reader. -->
		<p class="size" aria-hidden="true">Size {size}</p>
		<SizeSlider bind:size disabled={searching} />
		<!-- The clock every game online has: Clock::STANDARD in server/src/games.rs. -->
		<p class="quiet">10 minutes each, and 10 more seconds every move</p>
	</div>

	<!-- Once it's known who this browser plays as, so the lobby isn't joined twice over. -->
	{#if me.known}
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

<script lang="ts">
	// The front door, one click from a game: online with whoever's around, with a friend sent a
	// link, two people at this screen, or against the bot at a level, all on the board size chosen at
	// the top. Nobody chooses a side: it's drawn when the game starts. A game with a friend is casual;
	// online, an account chooses a rated game or a casual one (see PlayOnline).
	import { goto } from '$app/navigation';
	import { LADDER_SIZES } from '#lib/board/sizes.ts';
	import { LEVEL_NAME, LEVELS } from '#lib/bot/levels.ts';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import { primeChime } from '#lib/live/chime.ts';
	import { makeChallenge } from '#lib/live/challenges.ts';
	import { me } from '#lib/live/me.svelte.ts';

	let size = $state(9);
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

	<!-- The sizes say what they are; the words are for screen readers. -->
	<fieldset class="choices" disabled={searching}>
		<legend class="visually-hidden">Board size</legend>
		<div class="segments">
			{#each LADDER_SIZES as choice (choice)}
				<label><input type="radio" bind:group={size} value={choice} /> {choice}</label>
			{/each}
		</div>
	</fieldset>

	<!-- Once it's known who this browser plays as, so the lobby isn't joined twice over. -->
	{#if me.known}
		<PlayOnline {size} bind:searching>
			<button onclick={playAFriend} disabled={making}>Play a friend</button>
			<a class="button" href="/play/local?size={size}">Same device</a>
			{#snippet lines()}
				<p>
					Play a bot:
					{#each LEVELS as level, k (level)}
						{#if k > 0}{' · '}{/if}<a href="/play/bot?level={level}&size={size}">{LEVEL_NAME[level]}</a>
					{/each}
				</p>
			{/snippet}
		</PlayOnline>
	{/if}

	{#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
	/* One column, every row as wide as the next, in the middle of the page. */
	.start {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		width: min(100%, var(--text-width));
		margin: clamp(var(--space-4), 10vh, 6rem) auto 0;
	}
</style>

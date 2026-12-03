<script lang="ts">
	// The front door, one click from a game: online with whoever's around, with a friend sent a
	// link, two people at this screen, or against the bot at a level, all on the board size chosen at
	// the top. Online and with a friend, you play the side chosen there too; the bot draws sides at
	// random. A game with a friend is casual; online, an account chooses a rated game or a casual one
	// (see PlayOnline).
	import { goto } from '$app/navigation';
	import { LEVEL_NAME, LEVELS } from '#lib/bot/levels.ts';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import { primeChime } from '#lib/live/chime.ts';
	import { makeChallenge } from '#lib/live/challenges.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import type { ColorChoice } from '#lib/live/wire.ts';

	const SIZES = [9, 13, 19];
	const COLORS: { value: ColorChoice; label: string }[] = [
		{ value: 'B', label: 'Black' },
		{ value: 'random', label: "Don't care" },
		{ value: 'W', label: 'White' }
	];

	let size = $state(9);
	let color = $state<ColorChoice>('random');
	let making = $state(false);
	/** Whether Play online is searching: the size and side it searches for can't change meanwhile. */
	let searching = $state(false);
	let error = $state('');

	async function playAFriend(): Promise<void> {
		making = true;
		error = '';
		// Readied by this press, for when the friend accepts while the link's tab is hidden.
		primeChime();
		try {
			const { id } = await makeChallenge(size, color);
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

	<!-- The sizes and the stones say what they are; the words are for screen readers. -->
	<fieldset class="choices" disabled={searching}>
		<legend class="visually-hidden">Board size</legend>
		<div class="segments">
			{#each SIZES as choice (choice)}
				<label><input type="radio" bind:group={size} value={choice} /> {choice}</label>
			{/each}
		</div>
	</fieldset>

	<fieldset class="choices" disabled={searching}>
		<legend class="visually-hidden">You play</legend>
		<div class="segments drawn">
			{#each COLORS as choice (choice.value)}
				<label title={choice.label}>
					<input type="radio" bind:group={color} value={choice.value} />
					{@render stone(choice.value)}
					<span class="visually-hidden">{choice.label}</span>
				</label>
			{/each}
		</div>
	</fieldset>

	<!-- Once it's known who this browser plays as, so the lobby isn't joined twice over. -->
	{#if me.known}
		<PlayOnline {size} {color} bind:searching>
			<button onclick={playAFriend} disabled={making}>Play a friend</button>
			<a class="button" href="/play/local?size={size}">Same device</a>
			<p class="bot">
				Play a bot:
				{#each LEVELS as level, k (level)}{#if k > 0}{' · '}{/if}<a href="/play/bot?level={level}&size={size}">{LEVEL_NAME[level]}</a>{/each}
			</p>
		</PlayOnline>
	{/if}

	{#if error}<p role="alert">{error}</p>{/if}
</div>

<!-- A side's stone; for either side, a stone swirled half and half. -->
{#snippet stone(choice: ColorChoice)}
	<svg class="stone" viewBox="0 0 24 24" aria-hidden="true">
		{#if choice === 'random'}
			<circle cx="12" cy="12" r="10" fill="var(--white-stone)" />
			<path d="M12 2a10 10 0 0 1 0 20a5 5 0 0 1 0-10a5 5 0 0 0 0-10z" fill="var(--black-stone)" />
			<circle cx="12" cy="12" r="10" fill="none" />
		{:else}
			<circle cx="12" cy="12" r="10" fill={choice === 'B' ? 'var(--black-stone)' : 'var(--white-stone)'} />
		{/if}
	</svg>
{/snippet}

<style>
	/* One column, every row as wide as the next, in the middle of the page. */
	.start {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		width: min(100%, var(--text-width));
		margin: clamp(var(--space-4), 10vh, 6rem) auto 0;
	}

	/* Across the row, under the ways to play that are buttons. */
	.bot {
		grid-column: 1 / -1;
		margin: var(--space-1) 0 0;
	}

	.stone {
		display: block;
		width: 1.75rem;
		height: 1.75rem;
	}

	/* A rim, so a stone the colour of what's behind it still shows. */
	.stone circle {
		stroke: var(--ink-quiet);
		stroke-width: 1.25;
	}
</style>

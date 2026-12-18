<script lang="ts">
	// Playing whoever's around: Play online, with an account's choice of a rated game or a casual one
	// beside it, and the page's other ways to start a game under it, all giving way to the search
	// while there is one: a box outlined in ink, with what it's for, the time, and Cancel. A guest's
	// games are casual, and the page says how to play rated ones. So is a game at a custom size, off
	// the ladder, for now: in place of the choice, the page says so. The lobby does the talking (see
	// ./playLobby.svelte.ts); the page keeps it, as it lists who else is waiting too.
	import { page } from '$app/state';
	import { onMount, type Snippet } from 'svelte';
	import { LADDER_SIZES } from '../board/sizes';
	import { primeChime } from './chime';
	import { me } from './me.svelte';
	import type { PlayLobby } from './playLobby.svelte';
	import { signInLink } from './signingIn';
	import type { Searching } from './wire';

	let {
		lobby,
		/** The board size to look for. */
		size,
		/** The page's other ways to start a game, shown under Play online. */
		children
	}: { lobby: PlayLobby; size: number; children: Snippet } = $props();

	/** Whether an account would rather play rated or casual. */
	let wantsRated = $state(true);
	const account = $derived(!!me.player && !me.player.guest);
	/** Whether the size is one of the ladder's: a game at any other is casual for now. */
	const ladderSize = $derived(LADDER_SIZES.includes(size));
	/** Rated games are for accounts, at the ladder's sizes: a guest's are always casual. */
	const rated = $derived(account && ladderSize && wantsRated);

	// The choice follows a search however it began, such as one Play again started, so that once
	// it's cancelled, searching again asks for the same. Not a custom size's, which is casual
	// whatever was chosen: back at the ladder's size, the choice is as it was.
	$effect(() => {
		if (lobby.yours && account && LADDER_SIZES.includes(lobby.yours.size)) wantsRated = lobby.yours.rated;
	});

	let now = $state(Date.now());

	onMount(() => {
		const ticking = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(ticking);
	});

	// Each press readies the chime too: browsers let a page play sound only after a press.
	function playOnline(): void {
		primeChime();
		lobby.playOnline(size, rated);
	}

	/** What a search is for, in words. */
	function lookingFor(search: Searching): string {
		// Casual is said only when it was chosen: every game a guest plays is.
		const kind = !search.rated && me.player && !me.player.guest ? 'casual ' : '';
		return `Looking for a ${kind}size ${search.size} game`;
	}

	/** How long a search has waited, as minutes and seconds. */
	function waited(search: Searching): string {
		const seconds = Math.max(0, Math.floor(search.waited + (now - lobby.arrived) / 1000));
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}
</script>

{#if lobby.yours}
	<div class="looking">
		<!-- The time stays with its dot, and the dot with the word before it, when the heading wraps. -->
		<h2>{lookingFor(lobby.yours)}&nbsp;<span class="nowrap">· {waited(lobby.yours)}</span></h2>
		<button onclick={() => lobby.cancel()}>Cancel</button>
	</div>
{:else}
	<div class="online">
		<button class="primary" onclick={playOnline} disabled={lobby.busy}>
			{lobby.joining ? 'Joining…' : 'Play online'}
		</button>
		{#if account && !ladderSize}
			<p class="quiet">Custom games are casual for now.</p>
		{:else if account}
			<fieldset class="choices" disabled={lobby.busy}>
				<legend class="visually-hidden">Rated or casual</legend>
				<div class="segments">
					<label><input type="radio" name="kind" checked={rated} onchange={() => (wantsRated = true)} /> Rated</label>
					<label><input type="radio" name="kind" checked={!rated} onchange={() => (wantsRated = false)} /> Casual</label>
				</div>
			</fieldset>
		{:else}
			<p class="quiet"><a href={signInLink('/signup', page.url)}>Sign up</a> for rated games.</p>
		{/if}
	</div>
	{@render children()}
{/if}

<style>
	.nowrap {
		white-space: nowrap;
	}

	/* Play online, with an account's choice of rated or casual, or a guest's line, beside it. */
	.online {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-bottom: var(--space-4);
	}

	.online p {
		margin: 0;
		font-size: 0.875rem;
	}

	/* Small beside the button: what's chosen is Play online. */
	.online .segments label {
		padding: 0.25rem 0.8rem;
		font-size: 0.875rem;
	}

	/* While searching, this stands where the ways to start a game were, outlined in ink as what the
	   page is doing now, as a friend's link is waited for. */
	.looking {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 2px solid var(--ink);
		border-radius: 1.25rem;
	}

	.looking h2 {
		margin: 0;
		font-size: 1.25rem;
		font-variant-numeric: tabular-nums;
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

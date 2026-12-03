<script lang="ts">
	// Playing whoever's around: Play online, with its choice of a rated game or a casual one, beside
	// the page's other ways to start a game, as buttons and quiet lines under them, which all give
	// way to the search while there is one. The
	// lobby does the talking (see ./playLobby.svelte.ts). This page is where you wait, so the lobby
	// lives as long as it does.
	import { goto } from '$app/navigation';
	import { onMount, type Snippet } from 'svelte';
	import { SIDE_NAME } from '#lib/words.ts';
	import { chime, primeChime } from './chime';
	import { me } from './me.svelte';
	import { PlayLobby } from './playLobby.svelte';
	import type { ColorChoice, Searching } from './wire';

	let {
		/** The board size to look for. */
		size,
		/** The side to ask for. */
		color,
		/** The page's other ways to start a game, as buttons, shown beside Play online. */
		children,
		/** More ways to start a game, as quiet lines, shown under the buttons. */
		lines,
		/** Whether this page is searching, or about to: what it searches for is fixed meanwhile. */
		searching = $bindable(false)
	}: { size: number; color: ColorChoice; children: Snippet; lines?: Snippet; searching?: boolean } = $props();

	/** Whether an account would rather play rated or casual. */
	let wantsRated = $state(true);
	const account = $derived(!!me.player && !me.player.guest);
	/** Rated games are for accounts: a guest's are always casual. */
	const rated = $derived(account && wantsRated);

	const lobby = new PlayLobby({
		// This page's game has begun: it goes there, with a sound if nobody's looking.
		started: (game) => {
			if (document.hidden) chime();
			goto(`/game/${game}`);
		}
	});
	let now = $state(Date.now());

	/** Who this browser plays as. Derived, so it changes only when the name does. */
	const playingAs = $derived(me.player?.name ?? null);

	// The server knows whose socket it is by the browser's cookie, so the socket is opened again
	// whenever the browser starts playing as someone else, such as when it becomes a guest.
	$effect(() => {
		lobby.connect(playingAs);
	});

	$effect(() => {
		searching = lobby.yours !== null || lobby.busy;
	});

	onMount(() => {
		const ticking = setInterval(() => (now = Date.now()), 1000);
		return () => {
			clearInterval(ticking);
			lobby.close();
		};
	});

	// Each press readies the chime too: browsers let a page play sound only after a press.
	function playOnline(): void {
		primeChime();
		lobby.playOnline(size, color, rated);
	}

	/** What a search is for, in words. */
	function lookingFor(search: Searching): string {
		const side = search.color === 'random' ? '' : ` as ${SIDE_NAME[search.color]}`;
		// Casual is said only when it was chosen: every game a guest plays is.
		const kind = !search.rated && me.player && !me.player.guest ? 'casual ' : '';
		return `Looking for a ${kind}size ${search.size} game${side}`;
	}

	/** How long a search has waited, as minutes and seconds. */
	function waited(search: Searching): string {
		const seconds = Math.max(0, Math.floor(search.waited + (now - lobby.arrived) / 1000));
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}
</script>

{#if lobby.yours}
	<div class="looking">
		<h2>{lookingFor(lobby.yours)}</h2>
		<p>Waiting {waited(lobby.yours)}.</p>
		<button onclick={() => lobby.cancel()}>Cancel</button>
	</div>
{:else}
	<div class="ways">
		<div class="online">
			<button class="primary" onclick={playOnline} disabled={lobby.busy}>
				{lobby.joining ? 'Joining…' : 'Play online'}
			</button>
			<fieldset class="choices" disabled={lobby.busy}>
				<legend class="visually-hidden">Rated or casual</legend>
				<div class="segments">
					<label title={account ? undefined : 'Rated games are for players with an account'}>
						<input type="radio" name="kind" checked={rated} disabled={!account} onchange={() => (wantsRated = true)} />
						Rated
					</label>
					<label>
						<input type="radio" name="kind" checked={!rated} onchange={() => (wantsRated = false)} />
						Casual
					</label>
				</div>
			</fieldset>
		</div>
		{@render children()}
	</div>
	{#if lines}<div class="lines">{@render lines()}</div>{/if}
	{#if !account}<p class="quiet">Rated games are for players with an account.</p>{/if}
{/if}
{#if !lobby.connected}<p class="quiet">Reconnecting…</p>{/if}
{#if lobby.error}<p role="alert">{lobby.error}</p>{/if}

<style>
	/* The ways to start a game: Play online across the row, the page's others sharing the next. */
	.ways {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	.ways > :global(*) {
		width: 100%;
	}

	.ways > :first-child {
		grid-column: 1 / -1;
	}

	/* Play online, with its choice of rated or casual beside it. */
	.online {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: var(--space-2);
	}

	.lines {
		margin-top: var(--space-2);
	}

	.lines :global(p) {
		margin: 0;
	}

	/* While searching, this stands where the ways to start a game were. */
	.looking {
		padding: var(--space-4);
		border-radius: 1.25rem;
		background: var(--panel);
	}

	.looking h2 {
		margin-bottom: var(--space-2);
		font-size: 1.25rem;
	}

	.looking p {
		margin-bottom: var(--space-3);
		color: var(--ink-quiet);
	}

	/* Cancel, set off from the panel it's on. */
	.looking button {
		background: var(--page);
	}

	.looking button:hover {
		background: var(--panel-hover);
	}

	.quiet {
		color: var(--ink-quiet);
	}

	[role='alert'],
	.quiet {
		margin-top: var(--space-3);
	}
</style>

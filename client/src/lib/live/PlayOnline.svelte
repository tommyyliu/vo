<script lang="ts">
	// Playing whoever's around: shows the Play page's lobby, which does the talking (see
	// ./playLobby.svelte.ts). This page is where you wait, so the lobby lives as long as it does.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Name from './Name.svelte';
	import { chime, primeChime } from './chime';
	import { me } from './me.svelte';
	import { PlayLobby } from './playLobby.svelte';
	import type { OpenGame } from './wire';

	let {
		/** The board size quick play looks for. */
		size
	}: { size: number } = $props();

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
		lobby.playOnline(size);
	}

	function take(game: OpenGame): void {
		primeChime();
		lobby.take(game);
	}

	/** How long a search has waited, as minutes and seconds. */
	function waited(search: { waited: number }): string {
		const seconds = Math.max(0, Math.floor(search.waited + (now - lobby.arrived) / 1000));
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}
</script>

<h2>Play online</h2>
{#if lobby.yours}
	<p>
		Looking for a game on a board {lobby.yours.size} stones across… {waited(lobby.yours)}
		<button onclick={() => lobby.cancel()}>Cancel</button>
	</p>
	<p>Stay on this page while you wait: leaving it ends the search.</p>
{:else}
	<p>
		<button onclick={playOnline} disabled={lobby.busy}>
			{lobby.joining?.type === 'search' ? 'Joining…' : 'Play online'}
		</button>
		Plays whoever is waiting for a game of this size, or waits for someone.
	</p>
{/if}
{#if !lobby.connected}<p>Reconnecting…</p>{/if}
{#if lobby.error}<p role="alert">{lobby.error}</p>{/if}

<h3>Open games</h3>
{#if lobby.open.length === 0}
	<p>Nobody else is waiting right now.</p>
{:else}
	<ul>
		{#each lobby.open as game (game.search)}
			<li>
				<Name player={game.player} /> · board {game.size} · waiting {waited(game)}
			<button onclick={() => take(game)} disabled={lobby.busy}>
				{lobby.joining?.type === 'take' && lobby.joining.search === game.search ? 'Joining…' : 'Play'}
			</button>
			</li>
		{/each}
	</ul>
{/if}
<p>{lobby.here === 1 ? '1 person' : `${lobby.here} people`} on this page now.</p>

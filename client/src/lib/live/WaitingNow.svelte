<script lang="ts">
	// Who's waiting for a game on Play, oldest first: a row each with the name, a rating where it's
	// an account's at a ladder size, the size, rated or casual, and Play to take their game. Your own
	// search heads the list, outlined. A rated search has no Play for a guest, who can't play one.
	// Play is a button, not a link: taking a game is an action, and ends any wait of your own.
	import { primeChime } from './chime';
	import { me } from './me.svelte';
	import Name from './Name.svelte';
	import type { PlayLobby } from './playLobby.svelte';
	import { rating } from '#lib/words.ts';

	let { lobby, ontake }: { lobby: PlayLobby; /** Called as a game is taken, before it starts. */ ontake: () => void } =
		$props();

	const guest = $derived(!me.player || me.player.guest);
	const count = $derived(lobby.waiting.length + (lobby.yours ? 1 : 0));

	/** A search in words: its size, and rated or casual. */
	const kind = (size: number, rated: boolean) => `Size ${size} · ${rated ? 'Rated' : 'Casual'}`;

	function take(id: number): void {
		// Readied by this press, for when the game starts while the tab is hidden.
		primeChime();
		ontake();
		lobby.take(id);
	}
</script>

<section aria-labelledby="waiting-now">
	<h2 id="waiting-now">Waiting now{#if count}&nbsp;<span class="count">{count}</span>{/if}</h2>
	<ul>
		{#if lobby.yours}
			<li class="yours">
				<div>
					<p class="name">You</p>
					<p class="quiet">{kind(lobby.yours.size, lobby.yours.rated)}</p>
				</div>
			</li>
		{/if}
		{#each lobby.waiting as waiter (waiter.id)}
			<li>
				<div>
					<p class="name">
						<strong><Name player={waiter.player} link /></strong>
						{#if waiter.rating}{rating(waiter.rating)}{/if}
					</p>
					<p class="quiet">{kind(waiter.size, waiter.rated)}</p>
				</div>
				{#if !(waiter.rated && guest)}
					<button class="link" onclick={() => take(waiter.id)} disabled={lobby.busy} aria-label="Play {waiter.player.name}">
						Play
					</button>
				{/if}
			</li>
		{:else}
			{#if !lobby.yours}<li class="quiet">Nobody's waiting right now.</li>{/if}
		{/each}
	</ul>
</section>

<style>
	h2 {
		margin-bottom: var(--space-3);
		font-size: 1.25rem;
	}

	.count {
		color: var(--ink-quiet);
	}

	ul {
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--line);
		list-style: none;
	}

	/* Plain rows with a line between them, Play at the end. */
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--line);
	}

	/* Your own search, outlined in ink as your seat is in a game. */
	li.yours {
		margin-block: var(--space-1);
		padding-inline: var(--space-3);
		border: 2px solid var(--ink);
		border-radius: 0.75rem;
	}

	p {
		margin: 0;
	}

	.name {
		font-size: 0.9375rem;
	}

	.name :global(a) {
		text-decoration: none;
	}

	.name :global(a:hover) {
		text-decoration: underline;
	}

	strong {
		font-weight: 600;
	}

	.quiet {
		color: var(--ink-quiet);
		font-size: 0.8125rem;
	}

	li.quiet {
		font-size: 0.9375rem;
	}

	button {
		font-weight: 600;
	}
</style>

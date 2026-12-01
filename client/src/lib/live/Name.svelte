<script lang="ts">
	// A player's name, with a name tag beside it when they're a guest: someone given a name on
	// arrival, rather than one who chose it. With `link`, the name goes to their profile.
	import type { PlayerName } from './wire';

	let { player, link = false }: { player: PlayerName; link?: boolean } = $props();
</script>

{#if link}<a href="/player/{encodeURIComponent(player.name)}">{player.name}</a>{:else}{player.name}{/if}{#if player.guest}<span class="tag" role="img" aria-label="guest" title="Guest: given this name on arrival"
		><svg viewBox="0 0 22 16" aria-hidden="true">
			<rect x="1" y="1" width="20" height="14" rx="2.5" fill="Canvas" />
			<path d="M1 3.5A2.5 2.5 0 0 1 3.5 1h15A2.5 2.5 0 0 1 21 3.5V6H1z" fill="#b0560c" />
			<rect x="1" y="1" width="20" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5" />
			<path d="M5.5 10.5h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
		</svg></span
	>{/if}

<style>
	.tag {
		margin-left: 0.3em;
	}

	/* Inline, so the name and its tag read as one line, copied or read aloud. */
	svg {
		height: 0.95em;
		width: auto;
		vertical-align: -0.12em;
	}
</style>

<script lang="ts">
	// A player's name, with a name tag beside it when they're a guest: someone given a name on
	// arrival, rather than one who chose it. The tag is a sticker with a G on it, the G drawn rather
	// than written, so copying the name doesn't take a G with it. With `link`, the name goes to their
	// profile.
	import type { PlayerName } from './wire';

	let { player, link = false }: { player: PlayerName; link?: boolean } = $props();
</script>

{#if link}<a href="/player/{encodeURIComponent(player.name)}">{player.name}</a>{:else}{player.name}{/if}{#if player.guest}<span class="tag" role="img" aria-label="guest"
		><svg viewBox="0 0 26 19" aria-hidden="true">
			<rect x="1" y="1" width="24" height="17" rx="3" fill="Canvas" />
			<path d="M1 4A3 3 0 0 1 4 1h18A3 3 0 0 1 25 4V5H1z" fill="#b0560c" />
			<rect x="1" y="1" width="24" height="17" rx="3" fill="none" stroke="currentColor" stroke-width="1.5" />
			<!-- The G: round from its top right to its right, then its bar in, as far from the band as from the bottom. -->
			<path d="M15.7 8.85A3.5 3.5 0 1 0 16.5 11.1H13.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
		</svg></span
	>{/if}

<style>
	.tag {
		margin-left: 0.3em;
	}

	/* Inline, so the name and its tag read as one line, copied or read aloud. */
	svg {
		height: 1.25em;
		width: auto;
		vertical-align: -0.25em;
	}
</style>

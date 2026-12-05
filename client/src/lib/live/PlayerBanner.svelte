<script lang="ts">
	// Someone's cells and name, side by side, as one link to their profile: what opens your own menu
	// in the header, and anyone's in a review. A real link, so it opens in a new tab as any link does.
	// A long name wraps.
	import Cells from '../Cells.svelte';
	import Name from './Name.svelte';
	import type { PlayerName } from './wire';

	let {
		player,
		size,
		role
	}: {
		player: PlayerName;
		/** How wide the cells are, as a CSS length. */
		size: string;
		/** Its role, where it's more than a link: an item in a menu. */
		role?: 'menuitem';
	} = $props();
</script>

<a class="banner" href="/player/{encodeURIComponent(player.name)}" {role}>
	<Cells name={player.name} {size} />
	<span class="name"><Name {player} /></span>
</a>

<style>
	.banner {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		border-radius: var(--round);
		color: inherit;
		text-decoration: none;
	}

	.name {
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: 1.0625rem;
		font-weight: 600;
	}

	.banner:hover .name {
		text-decoration: underline;
	}
</style>

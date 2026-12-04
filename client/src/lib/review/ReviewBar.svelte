<script lang="ts">
	// The bar above a review: the way back to its game, its title, and who played the game, with
	// their stones, its size and how it ended. On its right, a private review says so; the game's two
	// players have Rematch, so going over the game doesn't cost them one; and the menu has Download
	// SGF for anyone, and for the host Rename, Make public while it's private, and Delete.
	import Menu, { type MenuItem } from '../Menu.svelte';
	import Stone from '../Stone.svelte';
	import Name from '../live/Name.svelte';
	import Rematch from '../live/Rematch.svelte';
	import type { LiveGame } from '../live/liveGame.svelte';
	import type { GameRecord } from '../live/wire';
	import { ending } from '../words';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let {
		room,
		record,
		rematch,
		ondownload
	}: {
		room: ReviewRoom;
		record: GameRecord;
		/** The review's game, followed for a rematch, when this page's player played in it. */
		rematch: LiveGame | null;
		ondownload: () => void;
	} = $props();

	const items = $derived.by((): MenuItem[] => {
		const download = { label: 'Download SGF', onselect: ondownload };
		if (!room.hosting || room.deleted) return [download];
		return [
			{ label: 'Rename', onselect: rename },
			...(room.public ? [] : [{ label: 'Make public', onselect: () => room.makePublic() }]),
			download,
			{ label: 'Delete review', danger: true, onselect: remove }
		];
	});

	function rename(): void {
		const title = prompt('Rename this review', room.title);
		if (title?.trim() && title.trim() !== room.title) room.rename(title);
	}

	function remove(): void {
		if (confirm('Delete this review and its chat?')) room.delete();
	}
</script>

<div class="bar">
	<div class="about">
		<a class="button back" href="/game/{room.game}">← The game</a>
		<div class="what">
			<h1>{room.title}</h1>
			<p class="players">
				{#each ['B', 'W'] as const as side, i (side)}
					{#if i}<span class="quiet">vs</span>{/if}
					<span class="player"><Stone {side} /><Name player={side === 'B' ? record.black : record.white} link /></span>
				{/each}
				<span class="quiet">· Size {record.size} · {ending(record.result, { B: record.black.name, W: record.white.name })}</span>
			</p>
		</div>
	</div>
	<div class="ways">
		{#if !room.public}<span class="tag">Private</span>{/if}
		{#if rematch}<Rematch game={rematch} />{/if}
		<Menu label="Review" {items} />
	</div>
</div>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.about,
	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.what {
		display: grid;
		gap: 0.1rem;
		min-width: 0;
	}

	h1 {
		margin: 0;
		font-size: 1.25rem;
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
	}

	.back {
		min-height: 2.25rem;
		padding-inline: 1rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.players {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-2);
		font-size: 0.875rem;
	}

	.player {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-weight: 600;
	}

	.player :global(a) {
		text-decoration: none;
	}

	.player :global(a:hover) {
		text-decoration: underline;
	}

	.tag {
		padding: 0.1rem 0.6rem;
		border: 1px solid var(--line);
		border-radius: var(--round);
		color: var(--ink-quiet);
		font-size: 0.8rem;
		font-weight: 600;
	}
</style>

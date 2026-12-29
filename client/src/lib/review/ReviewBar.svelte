<script lang="ts">
	// The bar above a review: the way back to its game, then who played the game, with their stones,
	// its size and how it ended, under the review's title if it's been renamed; otherwise the players
	// are its title, as they'd say the same. Share opens the link and visibility controls. The game's two
	// players have Rematch, so going over the game doesn't cost them one; and the menu has New review
	// from here for anyone but whoever leads, Download SGF for anyone, and for the host Rename, Make
	// public while it isn't listed, and Delete.
	//
	// A review with no game, of a tree alone such as an SGF file's, has no way back and no rematch:
	// its title, then who played and how it ended, as far as its tree says.
	import Menu, { type MenuItem } from '../Menu.svelte';
	import ShareReview from './ShareReview.svelte';
	import Stone from '../Stone.svelte';
	import Name from '../live/Name.svelte';
	import Rematch from '../live/Rematch.svelte';
	import type { LiveGame } from '../live/liveGame.svelte';
	import type { GameInfo } from '../analysis/sgf';
	import { readResult } from '../analysis/sgf';
	import type { GameRecord } from '../live/wire';
	import { ending } from '../words';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let {
		room,
		record,
		info,
		rematch,
		ondownload
	}: {
		room: ReviewRoom;
		/** The game's record: null for a review with no game. */
		record: GameRecord | null;
		/** Who played and how it ended, as the tree says, for a review with no game. */
		info: GameInfo;
		/** The review's game, followed for a rematch, when this page's player played in it. */
		rematch: LiveGame | null;
		ondownload: () => void;
	} = $props();

	/** The title a review is given, and keeps until renamed: server/src/reviews.rs's title. */
	const given = $derived(record ? `${record.black.name} vs ${record.white.name}` : null);

	const items = $derived.by((): MenuItem[] => {
		const yours: MenuItem[] =
			room.you && !room.leading && !room.deleted ? [{ label: 'New review from here', onselect: () => room.newReviewFromHere() }] : [];
		const download = { label: 'Download SGF', onselect: ondownload };
		if (!room.hosting || room.deleted) return [...yours, download];
		return [
			...yours,
			{ label: 'Rename', onselect: rename },
			...(room.public ? [] : [{ label: 'Make public', onselect: () => room.makePublic() }]),
			download,
			{ label: 'Delete review', danger: true, onselect: remove }
		];
	});

	const about = $derived(record ? `Size ${record.size} · ${ending(record.result, { B: record.black.name, W: record.white.name })}` : treeAbout(info, room.title));

	/** Who played and how it ended, as a tree with no game says, as far as it does: who played only if the title doesn't say. */
	function treeAbout({ black, white, result }: GameInfo, title: string): string {
		const named = black || white ? `${black ?? 'Black'} vs ${white ?? 'White'}` : '';
		const players = named === title ? '' : named;
		const read = result ? readResult(result) : null;
		const ended = read ? ending(read, { B: black ?? 'Black', W: white ?? 'White' }) : '';
		return [players, ended].filter(Boolean).join(' · ');
	}

	function rename(): void {
		const title = prompt('Rename this review', room.title);
		if (title?.trim() && title.trim() !== room.title) room.rename(title);
	}

	function remove(): void {
		if (confirm('Delete this review and its chat?')) room.delete();
	}
</script>

{#snippet players()}
	{#each ['B', 'W'] as const as side, i (side)}
		<span class="player">
			{#if i}<span class="quiet">vs</span>{/if}
			<Stone {side} /><Name player={side === 'B' ? record!.black : record!.white} link />
		</span>
	{/each}
{/snippet}

<div class="bar">
	{#if room.game !== null}<a class="button back" href="/game/{room.game}">← The game</a>{/if}
	<div class="what">
		{#if !record}
			<h1>{room.title}</h1>
			{#if about}<p class="quiet">{about}</p>{/if}
		{:else if room.title === given}
			<h1 class="players">{@render players()}</h1>
			<p class="quiet">{about}</p>
		{:else}
			<h1>{room.title}</h1>
			<p class="players">{@render players()}<span class="quiet">· {about}</span></p>
		{/if}
	</div>
	<div class="ways">
		{#if !room.public}<span class="tag">{room.unlisted ? 'Unlisted' : 'Private'}</span>{/if}
		{#if rematch}<Rematch game={rematch} />{/if}
		{#if !room.deleted}<ShareReview {room} />{/if}
		<Menu label="Review" {items} />
	</div>
</div>

<style>
	/* The way back, what's gone over, then the ways on; on a phone, the way back and the ways on
	   share a row above the rest. */
	.bar {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		grid-template-areas: 'back what ways';
		align-items: center;
		gap: var(--space-2) var(--space-4);
		padding-bottom: var(--space-3);
		border-bottom: 1px solid var(--line);
	}

	@media (width < 50rem) {
		.bar {
			grid-template-columns: auto minmax(0, 1fr);
			grid-template-areas: 'back ways' 'what what';
			justify-content: space-between;
		}
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.ways {
		grid-area: ways;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
	}

	.what {
		grid-area: what;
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
		grid-area: back;
		justify-self: start;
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
	}

	p,
	p.players {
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

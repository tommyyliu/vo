<script lang="ts">
	// A game as a card in a list of them: its board, which opens it, then each player with their
	// stone, name and rating if the game is rated, and a line on how far it's come or how it ended.
	// In a live game the side to play is outlined; in a finished one the winner stands out, the
	// other player quiet. Watch and Play list games this way, and Watch its reviews going on. Until
	// its board is drawn, a blank square stands in its place.
	import BoardGlance from '#lib/board/BoardGlance.svelte';
	import type { BoardScene } from '#lib/board/scene.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import Stone from '#lib/Stone.svelte';
	import { rating } from '#lib/words.ts';
	import Name from './Name.svelte';
	import type { GameRatings, PlayerName, Side } from './wire';

	let {
		game,
		scene,
		href,
		opens,
		px,
		line,
		title = '',
		toPlay,
		winner
	}: {
		/** Who played it, and their ratings if it's rated: null for a review with no game, shown by its `title`. */
		game: { black: PlayerName; white: PlayerName; ratings: GameRatings | null } | null;
		title?: string;
		scene: BoardScene | undefined;
		/** Where the board leads: the game, or its review. */
		href: string;
		/** What following the board does, said to a screen reader before the players: Watch, Review, Join the review of. */
		opens: string;
		/** The board's size in CSS pixels, before the list scales it to its column. */
		px: number;
		/** How far in it is, or how it ended. */
		line: string;
		/** The side to play, in a live game. */
		toPlay?: Side;
		/** The winner, in a finished game: null for a tie. */
		winner?: Side | null;
	} = $props();

	const look = siteLook();
</script>

<li>
	<a class="board" {href} aria-label="{opens} {game ? `${game.black.name} and ${game.white.name}` : title}">
		{#if scene}
			<BoardGlance {scene} look={look.current} {px} />
		{:else}
			<div class="no-board"></div>
		{/if}
	</a>
	{#if !game}
		<p class="player">{title}</p>
	{:else}
		{#each ['B', 'W'] as const as side (side)}
			{@const player = side === 'B' ? game.black : game.white}
			{@const sideRating = game.ratings && (side === 'B' ? game.ratings.black : game.ratings.white)}
			<p class="player" class:lost={winner && winner !== side}>
				<Stone {side} toPlay={toPlay === side} />
				<Name {player} link />
				{#if sideRating}<span class="quiet">{rating(sideRating.before)}</span>{/if}
				{#if toPlay === side}<span class="visually-hidden">to play</span>{/if}
				{#if winner === side}<span class="visually-hidden">won</span>{/if}
			</p>
		{/each}
	{/if}
	<p class="quiet line">{line}</p>
</li>

<style>
	li {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.board {
		display: block;
		margin-bottom: var(--space-2);
		border-radius: 0.375rem;
	}

	.board :global(svg),
	.no-board {
		width: 100%;
		height: auto;
		aspect-ratio: 1;
	}

	.no-board {
		border-radius: 0.375rem;
		background: var(--panel);
	}

	/* A player: their stone, name, and rating if the game is rated. A long name is cut short, never
	   its guest tag or rating. */
	.player {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: 1.0625rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.player > :global(*) {
		flex: none;
	}

	.player > :global(a) {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.player > :global(.tag) {
		margin-left: 0;
	}

	/* The loser of a finished game, quiet, so the winner stands out. */
	.player.lost {
		color: var(--ink-quiet);
		font-weight: 400;
	}

	.player .quiet {
		font-weight: 400;
	}

	.player :global(a) {
		text-decoration: none;
	}

	.player :global(a:hover) {
		text-decoration: underline;
	}

	.line {
		margin-top: var(--space-1);
		font-size: 0.9375rem;
	}
</style>

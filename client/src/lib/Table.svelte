<script lang="ts">
	// A game at the table, online or at one screen. On the left, the board, as big as the screen is
	// tall, with room round it for its ring, and its balance beside it. On the right, a column level
	// with the board's top and bottom edges: a line about the game, the side seated at the top, the
	// news, talk, the side seated at the bottom, and what its player can do. On a narrow screen, one
	// column: the line, the top seat, the board, the news, the bottom seat, what to do, and talk last.
	import type { Snippet } from 'svelte';

	interface Props {
		/** A line about the game, such as its size and whether it's rated. */
		about: string;
		board: Snippet;
		balance: Snippet;
		/** The side seated at the top of the screen: the opponent, or White. */
		far: Snippet;
		/** What's happening, and anything that waits on a player's word. */
		news: Snippet;
		/** A game's chat, if it has one. */
		talk?: Snippet;
		/** The side seated at the bottom of the screen: the page's own player, or Black. */
		near: Snippet;
		/** What the player at the bottom can do, as buttons. */
		moves: Snippet;
	}

	let { about, board, balance, far, news, talk, near, moves }: Props = $props();
</script>

<div class="table">
	<div class="play">
		<div class="board-room">{@render board()}</div>
		{@render balance()}
	</div>
	<p class="about">{about}</p>
	<div class="far">{@render far()}</div>
	<div class="news">{@render news()}</div>
	{#if talk}<div class="talk">{@render talk()}</div>{/if}
	<div class="near">{@render near()}</div>
	<div class="moves actions">{@render moves()}</div>
</div>

<style>
	.table {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
	}

	.about {
		order: -1;
		margin: 0;
		color: var(--ink-quiet);
		font-size: 0.85rem;
	}

	.far {
		order: 0;
	}

	.play {
		order: 1;
		display: flex;
		gap: var(--space-3);
	}

	.board-room {
		flex: 1;
		padding: var(--ring-room);
	}

	.news {
		order: 2;
		display: grid;
		gap: var(--space-2);
	}

	.news :global(p) {
		margin: 0;
	}

	.near {
		order: 3;
	}

	.moves {
		order: 4;
	}

	.talk {
		order: 5;
	}

	@media (min-width: 50rem) {
		.table {
			/* The board as big as the screen is tall: the screen less the site's header, the page's
			   margins (app.css, main), and the room round the board. */
			--board: calc(100svh - var(--header-height) - var(--space-4) - var(--space-5) - 2 * var(--ring-room));
			grid-template-columns: minmax(0, max-content) 22rem;
			grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
			grid-template-areas:
				'play about'
				'play far'
				'play news'
				'play talk'
				'play near'
				'play moves';
			justify-content: center;
			column-gap: var(--space-5);
			row-gap: 0;
		}

		.play {
			grid-area: play;
			align-self: start;
		}

		/* As wide as the board is meant to be, room and all, which sizes the board's column; and
		   narrower when the screen is. */
		.board-room {
			flex: 0 1 auto;
			min-width: 0;
			width: calc(var(--board) + 2 * var(--ring-room));
		}

		.about {
			grid-area: about;
			padding-block: var(--ring-room) var(--space-2);
			border-bottom: 1px solid var(--line);
		}

		.far {
			grid-area: far;
		}

		.news {
			grid-area: news;
			padding-block: var(--space-3);
		}

		.talk {
			grid-area: talk;
			align-self: end;
			padding-bottom: var(--space-3);
		}

		.near {
			grid-area: near;
		}

		.moves {
			grid-area: moves;
			padding-top: var(--space-3);
		}
	}
</style>

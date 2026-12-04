<script lang="ts">
	// A game at the table, online or at one screen. The board, as big as the screen is tall, with room
	// round it for its ring and its balance beside it, and each side's seat a bar on its own side of
	// the board: the side seated at the top above it, the one at the bottom below. On a wide screen a
	// column beside them, level with their top and bottom: a line about the game, the news, talk, and
	// at its foot what the player at the bottom can do. On a narrow screen, one column: the line, the
	// seats and the board, the news, what to do, and talk last.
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
		<div class="far">{@render far()}</div>
		<div class="board-room">{@render board()}</div>
		<div class="balance-room">{@render balance()}</div>
		<div class="near">{@render near()}</div>
	</div>
	<p class="about">{about}</p>
	<div class="news">{@render news()}</div>
	{#if talk}<div class="talk">{@render talk()}</div>{/if}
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

	/* The seats in the board's column, above and below it, so each is as wide as the board and no
	   wider; the balance in a column of its own, level with the board alone. */
	.play {
		order: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'far .'
			'board balance'
			'near .';
		column-gap: var(--space-3);
		row-gap: var(--space-2);
	}

	.far {
		grid-area: far;
	}

	.near {
		grid-area: near;
	}

	/* The seats line up with the board's edges, inside the room round it. */
	.far,
	.near {
		margin-inline: var(--ring-room);
	}

	.board-room {
		grid-area: board;
		padding: var(--ring-room);
	}

	.balance-room {
		grid-area: balance;
		display: flex;
	}

	.news {
		order: 2;
		display: grid;
		gap: var(--space-2);
	}

	.news :global(p) {
		margin: 0;
	}

	.moves {
		order: 3;
	}

	.talk {
		order: 4;
	}

	@media (min-width: 50rem) {
		.table {
			/* The board as big as the screen is tall: the screen less the site's header, the page's
			   margins (app.css, main), the room round the board, and a seat and its gap above and
			   below it (the seat's height is lib/Seat.svelte's). */
			--board: calc(
				100svh - var(--header-height) - var(--space-4) - var(--space-5) - 2 * var(--ring-room) - 2 *
					(3.5rem + var(--space-2))
			);
			grid-template-columns: minmax(0, max-content) 22rem;
			grid-template-rows: auto auto minmax(0, 1fr) auto;
			grid-template-areas:
				'play about'
				'play news'
				'play talk'
				'play moves';
			justify-content: center;
			column-gap: var(--space-5);
			row-gap: 0;
		}

		.play {
			grid-area: play;
			align-self: start;
			grid-template-columns: minmax(0, max-content) auto;
		}

		/* As wide as the board is meant to be, room and all, which sizes the board's column; and
		   narrower when the screen is. */
		.board-room {
			min-width: 0;
			width: calc(var(--board) + 2 * var(--ring-room));
		}

		.about {
			grid-area: about;
			padding-block: var(--ring-room) var(--space-2);
			border-bottom: 1px solid var(--line);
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

		.moves {
			grid-area: moves;
			padding-top: var(--space-3);
		}
	}
</style>

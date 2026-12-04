<script lang="ts" module>
	import type { PlayerName } from '#lib/live/wire.ts';

	/** The player in a seat, online. At one screen there's none, and the side's name stands in. */
	export interface Seated {
		player: PlayerName;
		/** Whether it's the page's own player. */
		you: boolean;
		/** Their rating, in a rated game, as words show it: before the game, and once it's rated, after it and how it moved. */
		rating: string | null;
		/** Whether the name goes to their profile: only once the game is over, since following it mid-game would leave the game. */
		linked: boolean;
	}
</script>

<script lang="ts">
	// One side at a game, as the page seats it: a quiet bar on that side of the board (lib/Table.svelte)
	// with its stone and player, then its share of the board and the share it needs to win, and its
	// clock at the end, or how the game ended for it once it's over. Whose move it is shows on the
	// seat: filled with ink for a player at this screen, and saying so; outlined for anyone else, so a
	// page stays calm while it waits without looking switched off. A bot's seat says what it's doing
	// instead.
	import { percent, SIDE_NAME } from '#lib/words.ts';
	import Name from '#lib/live/Name.svelte';
	import Stone from '#lib/Stone.svelte';
	import type { Side } from '#lib/live/wire.ts';

	interface Props {
		side: Side;
		seated?: Seated | null;
		/** What a seat with nobody online in it is called, such as "You": the side's name when not given. */
		name?: string | null;
		/** Their time left, as the page shows it, in a game with clocks. */
		clock?: string | null;
		/** How the game ended for them, such as "Won by 6.7%", shown where the clock was once it's over. */
		result?: string | null;
		/** Their share of the board now, from 0 to 1, and after the move being aimed, if one is. */
		share: number;
		aimed?: number | null;
		/** The share they need to win, komi counted, while the game goes on. */
		toWin: number | null;
		/** Whether it's this side's move: `lit` for a player at this screen, `outlined` for anyone else. */
		turn?: 'lit' | 'outlined' | null;
		/** What a lit seat says, such as "Your move". A seat that can be lit keeps room for it. */
		call?: string | null;
		/** What a bot in the seat is doing, such as "Thinking…", or "" for nothing now. A seat given it keeps room for it. */
		doing?: string | null;
	}

	let {
		side,
		seated = null,
		name = null,
		clock = null,
		result = null,
		share,
		aimed = null,
		toWin,
		turn = null,
		call = null,
		doing = null
	}: Props = $props();
</script>

<section class="seat" class:lit={turn === 'lit'} class:outlined={turn === 'outlined'} aria-label={seated ? `${SIDE_NAME[side]}: ${seated.player.name}` : name ? `${SIDE_NAME[side]}: ${name}` : SIDE_NAME[side]}>
	<p class="who">
		<span class="player">
			<Stone {side} named={false} />
			<span class="name">{#if seated}<Name player={seated.player} link={seated.linked} />{:else}{name ?? SIDE_NAME[side]}{/if}</span>
		</span>
		{#if seated?.rating || seated?.you}
			<span class="details">
				{#if seated.rating}<span class="quiet">{seated.rating}</span>{/if}
				{#if seated.you}<span class="tag">you</span>{/if}
			</span>
		{/if}
	</p>
	{#if call !== null || doing !== null}<p class="call" aria-live="polite">{turn === 'lit' ? (call ?? '') : (doing ?? '')}</p>{/if}
	<p class="share">
		<span class="held"
			>{percent(share)}{#if aimed !== null && aimed !== share}&nbsp;→ <strong>{percent(aimed)}</strong>{/if}</span
		>
		{#if toWin !== null}<span>needs {percent(toWin)}</span>{/if}
	</p>
	{#if result !== null}<strong class="result">{result}</strong>
	{:else if clock !== null}<span class="clock">{clock}</span>{/if}
</section>

<style>
	/* A bar, filled or outlined only on its side's move. It's 3.5rem tall in one row, and 4.5rem in
	   two (below), which lib/Table.svelte takes off the board's height for it. */
	.seat {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: 0.35rem 0.9rem;
		border-radius: 0.8rem;
		transition:
			background 150ms ease,
			color 150ms ease,
			box-shadow 150ms ease;
	}

	.seat.lit {
		background: var(--ink);
		color: var(--page);
	}

	.seat.outlined {
		box-shadow: inset 0 0 0 1.5px var(--ink);
	}

	p {
		margin: 0;
	}

	/* The player takes the bar's room, so what follows sits at its end. Everything stays on one line,
	   so the bar's height never changes: short of room, the name is cut short. */
	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.player,
	.details {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.name {
		font-family: var(--display);
		font-size: clamp(1.05rem, 0.9rem + 0.5vw, 1.2rem);
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.name,
	.call {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.details {
		flex: none;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.tag {
		padding: 0 0.45rem;
		border: 1px solid currentColor;
		border-radius: var(--round);
		font-size: 0.75rem;
		font-weight: 600;
	}

	.call {
		font-size: 0.85rem;
		font-weight: 600;
	}

	/* Beside the clock, quieter than it: the share now, and under it the share to win. */
	.share {
		display: grid;
		justify-items: end;
		color: var(--ink-quiet);
		font-size: 0.95rem;
		font-variant-numeric: tabular-nums;
		line-height: 1.3;
	}

	.held {
		font-weight: 600;
	}

	.result {
		font-family: var(--display);
		font-size: clamp(1.2rem, 0.9rem + 1vw, 1.5rem);
		line-height: 1.1;
		letter-spacing: -0.01em;
		text-align: end;
	}

	.clock {
		font-family: var(--display);
		font-size: clamp(1.75rem, 1.2rem + 2vw, 2.25rem);
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.02em;
	}

	/* On the ink, the quiet words take the page's colour instead. */
	.lit .quiet,
	.lit .share {
		color: inherit;
	}

	/* A stone the colour of the ink would vanish into it: ringed in the page's colour, it stays a disc. */
	.lit :global(.stone) {
		box-shadow: 0 0 0 2px var(--page);
	}

	/* A seat with less room than one row needs for a name, its rating, what it says, its share and
	   its clock, as on a phone or a short screen: two rows of a fixed height, the player and the
	   clock, then their rating, what the seat says, and its share. */
	@container (max-width: 38rem) {
		.seat {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			grid-template-areas:
				'player player end'
				'details call share';
			gap: 0 var(--space-2);
			min-height: 4.5rem;
			padding-block: 0.3rem;
		}

		.who {
			display: contents;
		}

		.player {
			grid-area: player;
		}

		.details {
			grid-area: details;
		}

		.call {
			grid-area: call;
		}

		.share {
			grid-area: share;
			display: flex;
			gap: var(--space-2);
		}

		.clock,
		.result {
			grid-area: end;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.seat {
			transition: none;
		}
	}
</style>

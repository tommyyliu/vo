<script lang="ts" module>
	import type { PlayerName } from '#lib/live/wire.ts';

	/** The player in a seat, online. At one screen there's none, and the side's name stands in. */
	export interface Seated {
		player: PlayerName;
		/** Whether it's the page's own player. */
		you: boolean;
		/** Their rating before the game, in a rated one, as words show it. */
		rating: string | null;
		/** Whether the name goes to their profile: only once the game is over, since following it mid-game would leave the game. */
		linked: boolean;
	}
</script>

<script lang="ts">
	// One side at a game, as the page seats it: its stone and player, its clock, its share of the
	// board and the share it needs to win. Whose move it is shows on the seat: filled with ink for a
	// player at this screen, and saying so; outlined for anyone else, so a page stays calm while it
	// waits without looking switched off. A bot's seat says what it's doing instead.
	import { percent, SIDE_NAME } from '#lib/words.ts';
	import Name from '#lib/live/Name.svelte';
	import type { Side } from '#lib/live/wire.ts';

	interface Props {
		side: Side;
		seated?: Seated | null;
		/** What a seat with nobody online in it is called, such as "You": the side's name when not given. */
		name?: string | null;
		/** Their time left, as the page shows it, in a game with clocks. */
		clock?: string | null;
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
		<span class="stone {side}" aria-hidden="true"></span>
		{#if seated}
			<span class="name"><Name player={seated.player} link={seated.linked} /></span>
			{#if seated.rating}<span class="quiet">{seated.rating}</span>{/if}
			{#if seated.you}<span class="tag">you</span>{/if}
		{:else}
			<span class="name">{name ?? SIDE_NAME[side]}</span>
		{/if}
	</p>
	<div class="row">
		{#if clock !== null}<span class="clock">{clock}</span>{/if}
		<p class="share">
			<span class="held"
				>{percent(share)}{#if aimed !== null && aimed !== share}&nbsp;→ <strong>{percent(aimed)}</strong>{/if}</span
			>
			{#if toWin !== null}<span class="quiet">needs {percent(toWin)}</span>{/if}
		</p>
	</div>
	{#if call !== null || doing !== null}<p class="call" aria-live="polite">{turn === 'lit' ? (call ?? '') : (doing ?? '')}</p>{/if}
</section>

<style>
	/* A card, filled or outlined only on its side's move. It reaches out past the column by as much as
	   it's padded, so its words line up with the column's: by less than the page's own margin
	   (app.css, .site), so a column at the screen's edge keeps its cards off it. */
	.seat {
		--bleed: var(--space-2);
		display: grid;
		gap: var(--space-1);
		margin-inline: calc(-1 * var(--bleed));
		padding: var(--space-3) var(--bleed);
		border-radius: 0.9rem;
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

	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.name {
		font-family: var(--display);
		font-size: 1.2rem;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.stone {
		width: 1.1rem;
		height: 1.1rem;
		flex: none;
		border: 1px solid var(--ink-quiet);
		border-radius: 50%;
	}

	.stone.B {
		background: var(--black-stone);
	}

	.stone.W {
		background: var(--white-stone);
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

	.row {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.clock {
		font-family: var(--display);
		font-size: clamp(2.5rem, 2rem + 1.5vw, 3.5rem);
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.03em;
	}

	/* Beside a clock, under it; alone, where the clock would be. */
	.share {
		display: grid;
		justify-items: end;
		padding-bottom: 0.2rem;
		font-variant-numeric: tabular-nums;
		font-size: 0.95rem;
	}

	.share:only-child {
		justify-items: start;
	}

	.held {
		font-weight: 600;
	}

	/* Room for the call always, so the seat keeps its height as the moves go back and forth. */
	.call {
		min-height: 1.4em;
		font-size: 0.85rem;
		font-weight: 600;
	}

	/* On the ink, the quiet words take the page's colour instead. */
	.lit .quiet {
		color: inherit;
	}

	/* A stone the colour of the ink would vanish into it: ringed in the page's colour, it stays a disc. */
	.lit .stone {
		box-shadow: 0 0 0 2px var(--page);
	}

	@media (prefers-reduced-motion: reduce) {
		.seat {
			transition: none;
		}
	}
</style>

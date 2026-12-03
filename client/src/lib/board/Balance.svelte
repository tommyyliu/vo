<script lang="ts">
	// How the board is split, as a bar as tall as the board it stands beside. The side at the bottom
	// fills it from there, in its land colour, and the other side from the top; on an empty board
	// neither holds anything, and the bar is bare. A line across marks the share the bottom side must
	// hold to win, komi counted. While a move is aimed, a band marks the land it would move from one
	// side to the other, in a stronger shade of the side that would gain it.
	import { percent, SIDE_NAME } from '#lib/words.ts';
	import { side, type Look } from './looks';
	import { shareToWin, type Color } from './rules';

	interface Props {
		/** Each side's share of the board, from 0 to 1, before komi. */
		score: Readonly<Record<Color, number>>;
		/** Each side's share after the move being aimed, if one is. */
		aimed?: Readonly<Record<Color, number>> | null;
		komi: number;
		/** The side that fills the bar from the bottom: the page's own player, or Black. */
		bottom: Color;
		look: Look;
	}

	let { score, aimed = null, komi, bottom, look }: Props = $props();

	const top = $derived(bottom === 'B' ? 'W' : 'B');
	const held = $derived(score[bottom]);
	/** What the aimed move would change, as the part of the bar between the two shares. */
	const change = $derived.by(() => {
		if (!aimed || aimed[bottom] === held) return null;
		const gainer: Color = aimed[bottom] > held ? bottom : top;
		return { from: Math.min(held, aimed[bottom]), to: Math.max(held, aimed[bottom]), color: side(look, gainer).open };
	});
	const label = $derived(
		(['B', 'W'] as const)
			.map((c) => `${SIDE_NAME[c]} holds ${percent(score[c])} of the board and needs ${percent(shareToWin(c, komi))} to win.`)
			.join(' ')
	);
</script>

<div class="balance" role="img" aria-label={label}>
	<div class="track">
		<div class="held bottom" style:height="{100 * held}%" style:background={side(look, bottom).open}></div>
		<div class="held top" style:height="{100 * score[top]}%" style:background={side(look, top).open}></div>
		{#if change}
			<div
				class="change"
				style:bottom="{100 * change.from}%"
				style:height="{100 * (change.to - change.from)}%"
				style:--land={change.color}
			></div>
		{/if}
	</div>
	<div class="to-win" style:bottom="{100 * shareToWin(bottom, komi)}%"></div>
</div>

<style>
	.balance {
		position: relative;
		width: 0.875rem;
		flex: none;
	}

	.track {
		position: absolute;
		inset: 0;
		overflow: hidden;
		border-radius: var(--round);
		background: var(--line);
	}

	.held,
	.change {
		position: absolute;
		left: 0;
		right: 0;
	}

	.held {
		transition: height 250ms ease;
	}

	.bottom {
		bottom: 0;
	}

	.top {
		top: 0;
	}

	/* Halfway from the land's own colour to the ink, so even a sliver of change shows. */
	.change {
		background: color-mix(in srgb, var(--land) 50%, var(--ink));
	}

	/* Sticks out either side, so it reads as a mark across the bar rather than a part of it. */
	.to-win {
		position: absolute;
		left: -0.3rem;
		right: -0.3rem;
		height: 2px;
		margin-bottom: -1px;
		background: var(--ink);
	}

	@media (prefers-reduced-motion: reduce) {
		.held {
			transition: none;
		}
	}
</style>

<script lang="ts">
	// The moves as a tree: each line its own lane, a dot for a move, a square for a setup or the
	// start, and a small dot for a note. On a wide screen it runs down, the keys following it; on a
	// phone it runs across. Every fifth move of the line played carries its number, and so does the
	// move shown, by its own stone; that one's ringed and, running down, sits on a band across the
	// tree. Pressing a node shows it.
	import { smallRim } from '../board/looks';
	import { siteLook } from '../board/siteLook.svelte';
	import { layout, type TreeNode } from './tree.svelte';

	let {
		root,
		current,
		/** Whether the tree runs across, rather than down. */
		across,
		onselect
	}: {
		root: TreeNode;
		current: TreeNode;
		across: boolean;
		onselect: (node: TreeNode) => void;
	} = $props();

	/** From one move to the next along a line. */
	const ALONG = 26;
	/** From one line to the next. */
	const ASIDE = 32;
	const DOT = 6.5;
	/** Room for the numbers: beside the tree running down, above it running across. */
	const NUMBERS = 36;
	const NUMBERS_ABOVE = 12;
	/** Room, running down, after the last lane, for a number after a stone in it. */
	const NUMBERS_AFTER = 20;

	const look = siteLook();

	/** Where the first lane starts, past the room for numbers. */
	const lanes = $derived(across ? NUMBERS_ABOVE : NUMBERS);

	const drawn = $derived.by(() => {
		const { placed, rows, columns } = layout(root);
		const where = new Map(placed.map((p) => [p.node, p]));
		const along = NUMBERS / 2 + columns * ALONG;
		const aside = lanes + rows * ASIDE + (across ? 0 : NUMBERS_AFTER);
		return { placed, where, width: across ? along : aside, height: across ? aside : along };
	});

	/** Where a node goes, from its depth in the tree and its line's lane, as x and y. */
	function at(depth: number, lane: number): [number, number] {
		const along = (across ? NUMBERS / 2 : 0) + depth * ALONG + ALONG / 2;
		const aside = lanes + lane * ASIDE + ASIDE / 2;
		return across ? [along, aside] : [aside, along];
	}

	/** The link from a node's parent to it: along the lane, or from the parent toward the next lane and in. */
	function link(depth: number, lane: number, parentLane: number): string {
		const [px, py] = at(depth - 1, parentLane);
		const [cx, cy] = at(depth, lane);
		if (lane === parentLane) return `M${px} ${py}L${cx} ${cy}`;
		const [bx, by] = at(depth - 1, lane - 1);
		const bend = across ? `M${px} ${py}V${by}` : `M${px} ${py}H${bx}`;
		return `${bend}L${cx} ${cy}`;
	}

	/**
	 * Where a node's number goes, always by the node itself: above it, running across; running down,
	 * in the column of numbers beside the line played, or just after a line tried's own stone, away
	 * from the line played, so it's never read as the number of the stone level with it there.
	 */
	function numberAt(depth: number, lane: number): { x: number; y: number; after: boolean } {
		const [x, y] = at(depth, lane);
		if (across) return { x, y: y - 14, after: false };
		return lane === 0 ? { x: NUMBERS - 10, y, after: false } : { x: x + DOT + 8, y, after: true };
	}

	/** The tree's own box, which scrolls: the only thing that does as the move shown changes. */
	let box = $state<HTMLDivElement>();
	/** How much of the tree the move shown keeps in sight beyond it, scrolled. */
	const MARGIN = 48;
	// Keeps the move shown in sight as it changes, scrolling the tree's box alone: scrollIntoView would
	// scroll the page and the panel round it too.
	$effect(() => {
		const shown = drawn.where.get(current);
		if (!box || !shown) return;
		const [x, y] = at(shown.column, shown.row);
		const into = (from: number, size: number, to: number) =>
			to - MARGIN < from ? to - MARGIN : to + MARGIN > from + size ? to + MARGIN - size : from;
		box.scrollTo({ left: into(box.scrollLeft, box.clientWidth, x), top: into(box.scrollTop, box.clientHeight, y) });
	});
</script>

<div class="tree" class:across bind:this={box}>
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the page's keys move through the tree) -->
	<svg width={drawn.width} height={drawn.height} role="img" aria-label="The moves, as a tree">
		{#if !across}
			{@const shown = drawn.where.get(current)}
			{#if shown}
				{@const [, y] = at(shown.column, 0)}
				<rect class="band" x="4" y={y - 11} width={drawn.width - 4} height="22" rx="11" />
			{/if}
		{/if}
		{#each drawn.placed as { node, column, row } (node)}
			{@const parent = node.parent && drawn.where.get(node.parent)}
			{#if parent}<path class="link" d={link(column, row, parent.row)} />{/if}
		{/each}
		{#each drawn.placed as { node, column, row, moveNumber } (node)}
			{@const [cx, cy] = at(column, row)}
			{@const isMove = node.action?.kind === 'move'}
			<g class="move" onclick={() => onselect(node)}>
				<!-- A larger target than the dot, for a finger. -->
				<circle class="target" {cx} {cy} r={ALONG / 2} />
				{#if isMove && (node === current || (row === 0 && moveNumber % 5 === 0))}
					{@const n = numberAt(column, row)}
					<text class="number" class:shown={node === current} class:after={n.after} x={n.x} y={n.y}>{moveNumber}</text>
				{/if}
				{#if node === current}<circle class="current" {cx} {cy} r={DOT + 3.5} />{/if}
				{#if !node.action || node.action.kind === 'setup'}
					<rect class="start" x={cx - DOT} y={cy - DOT} width={2 * DOT} height={2 * DOT} rx="2" />
				{:else if node.action.kind === 'note'}
					<circle class="start" {cx} {cy} r={DOT / 2} />
				{:else if node.action.move.kind === 'pass'}
					<circle class="pass" {cx} {cy} r={DOT - 1} />
				{:else}
					{@const colors = look.current[node.action.move.color]}
					<circle
						class={node.action.move.color === 'B' ? 'black' : 'white'}
						{cx}
						{cy}
						r={DOT}
						fill={colors.stone}
						stroke={smallRim(colors)}
						stroke-width="1"
					/>
				{/if}
				{#if node.comment.trim()}<circle class="said" cx={cx + DOT} cy={cy - DOT} r="2.5" />{/if}
			</g>
		{/each}
	</svg>
</div>

<style>
	/* The tree scrolls in its own box, and a scroll that reaches its end stops there rather than
	   moving whatever holds it. */
	.tree {
		max-height: 22rem;
		overflow: auto;
		overscroll-behavior: contain;
	}

	.tree.across {
		max-height: none;
	}

	svg {
		display: block;
	}

	.band {
		fill: var(--panel);
	}

	.number {
		fill: var(--ink-quiet);
		font-size: 11px;
		text-anchor: middle;
		dominant-baseline: central;
	}

	.number.shown {
		fill: var(--ink);
		font-weight: 600;
	}

	/* After a line tried's stone, ringed in the band's colour, to stay clear over a link or a stone. */
	.number.after {
		text-anchor: start;
		stroke: var(--panel);
		stroke-width: 3px;
		stroke-linejoin: round;
		paint-order: stroke;
	}

	.link {
		fill: none;
		stroke: var(--line);
		stroke-width: 1.5;
	}

	.move {
		cursor: pointer;
	}

	.target {
		fill: transparent;
	}

	.current {
		fill: none;
		stroke: var(--ink);
		stroke-width: 2;
	}

	.start,
	.pass {
		stroke: var(--ink-quiet);
		stroke-width: 1;
	}

	.start {
		fill: var(--page);
	}

	.pass {
		fill: var(--panel);
		stroke-dasharray: 2 2;
	}

	.said {
		fill: var(--ink);
	}
</style>

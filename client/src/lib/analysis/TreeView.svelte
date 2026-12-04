<script lang="ts">
	// The moves as a tree: each line its own lane, a dot for a move, a square for a setup or the
	// start, and a small dot for a note. On a wide screen it runs down, the keys following it; on a
	// phone it runs across. Every fifth move carries its number, and so does the one shown, which is
	// ringed, and, running down, sits on a band across the tree. Pressing a node shows it.
	//
	// In a review, a move on this board alone is drawn dashed, and so is the way to it. Whoever leads
	// is marked at their move: running down, named past the tree's last lane, clear of every move;
	// running across, by a mark under it alone, the page naming them.
	import { smallRim } from '../board/looks';
	import { siteLook } from '../board/siteLook.svelte';
	import { layout, type TreeNode } from './tree.svelte';

	let {
		root,
		current,
		/** Whether the tree runs across, rather than down. */
		across,
		own = () => false,
		leader = null,
		onselect
	}: {
		root: TreeNode;
		current: TreeNode;
		across: boolean;
		/** Whether a move is on this board alone. */
		own?: (node: TreeNode) => boolean;
		/** Where whoever leads a review is, and their name. */
		leader?: { node: TreeNode; name: string } | null;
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

	const look = siteLook();

	/** Where the first lane starts, past the room for numbers. */
	const lanes = $derived(across ? NUMBERS_ABOVE : NUMBERS);

	/** Room past the tree's last lane for the leader's name, running down. */
	const NAMED = 130;

	const drawn = $derived.by(() => {
		const { placed, rows, columns } = layout(root);
		const where = new Map(placed.map((p) => [p.node, p]));
		const along = NUMBERS / 2 + columns * ALONG;
		/** Where the last lane ends. */
		const edge = lanes + rows * ASIDE;
		const aside = edge + (leader && !across ? NAMED : 0);
		return { placed, where, edge, width: across ? along : aside, height: across ? aside : along };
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

	/** Where a node's number goes: beside the tree, level with it, or above its lane. */
	function numberAt(depth: number, lane: number): [number, number] {
		const [x, y] = at(depth, lane);
		return across ? [x, y - 14] : [NUMBERS - 10, y];
	}

	let ringed = $state<SVGCircleElement>();
	// Keeps the move shown in sight as it changes.
	$effect(() => {
		void current;
		ringed?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	});
</script>

<div class="tree" class:across>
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
			{#if parent}<path class="link" class:own={own(node)} d={link(column, row, parent.row)} />{/if}
		{/each}
		{#each drawn.placed as { node, column, row, moveNumber } (node)}
			{@const [cx, cy] = at(column, row)}
			{@const isMove = node.action?.kind === 'move'}
			<g class="move" onclick={() => onselect(node)}>
				<!-- A larger target than the dot, for a finger. -->
				<circle class="target" {cx} {cy} r={ALONG / 2} />
				{#if isMove && (node === current || (row === 0 && moveNumber % 5 === 0))}
					{@const [nx, ny] = numberAt(column, row)}
					<text class="number" class:shown={node === current} x={nx} y={ny}>{moveNumber}</text>
				{/if}
				{#if node === current}<circle class="current" bind:this={ringed} {cx} {cy} r={DOT + 3.5} />{/if}
				{#if !node.action || node.action.kind === 'setup'}
					<rect class="start" x={cx - DOT} y={cy - DOT} width={2 * DOT} height={2 * DOT} rx="2" />
				{:else if node.action.kind === 'note'}
					<circle class="start" {cx} {cy} r={DOT / 2} />
				{:else if node.action.move.kind === 'pass'}
					<circle class="pass" {cx} {cy} r={DOT - 1} />
				{:else if own(node)}
					<circle class="own" {cx} {cy} r={DOT} />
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
		{#if leader}
			{@const led = drawn.where.get(leader.node)}
			{#if led}
				{@const [lx, ly] = at(led.column, led.row)}
				{#if across}
					<text class="leader across" x={lx} y={ly + DOT + 8} aria-label="{leader.name} is here">▴</text>
				{:else}
					<text class="leader" x={drawn.edge} y={ly}>◂ {leader.name}</text>
				{/if}
			{/if}
		{/if}
	</svg>
</div>

<style>
	/* Scrolled, the move shown keeps a couple of moves in sight beyond it. */
	.tree {
		max-height: 22rem;
		overflow: auto;
		scroll-padding: 3rem;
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

	/* A move on this board alone: an outline, dashed, and so is the way to it. */
	.own {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.5;
		stroke-dasharray: 2.5 2;
	}

	.link.own {
		stroke: var(--ink-quiet);
		stroke-dasharray: 3 3;
	}

	.leader {
		fill: var(--ink);
		font-size: 11px;
		font-weight: 600;
		dominant-baseline: central;
	}

	.leader.across {
		text-anchor: middle;
	}
</style>

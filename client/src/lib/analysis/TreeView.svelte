<script lang="ts">
	// The tree of moves, drawn: a dot for each move in its side's colour, along its line's row, with
	// move numbers marked every ten. The current move is ringed, and pressing a dot goes there. The
	// arrow keys move through the tree too: the page handles those.
	import { layout, type TreeNode } from './tree';

	type Node = TreeNode<unknown>;

	let {
		root,
		current,
		/** Changes whenever a move goes into the tree or is taken out: the tree itself isn't watched. */
		shape,
		/** The moves something is said about. */
		commented,
		onselect
	}: {
		root: Node;
		current: Node;
		shape: number;
		commented: ReadonlySet<Node>;
		onselect: (node: Node) => void;
	} = $props();

	/** Pixels between columns, and between rows. */
	const STEP = 22;
	const DOT = 6.5;
	/** Room above the first row for the move numbers. */
	const TOP = 16;

	const drawn = $derived.by(() => {
		void shape;
		const { placed, rows, columns } = layout(root);
		const where = new Map(placed.map((p) => [p.node, p]));
		return { placed, where, width: columns * STEP, height: TOP + rows * STEP };
	});

	const x = (column: number) => column * STEP + STEP / 2;
	const y = (row: number) => TOP + row * STEP + STEP / 2;

	/** The link from a node's parent to it: along the row, or down from the parent and across. */
	function link(column: number, row: number, parentRow: number): string {
		const [px, py, cx, cy] = [x(column - 1), y(parentRow), x(column), y(row)];
		if (row === parentRow) return `M${px} ${py}H${cx}`;
		return `M${px} ${py}V${cy - STEP}L${cx} ${cy}`;
	}

	let ringed = $state<SVGCircleElement>();
	// Keeps the current move in sight as it changes.
	$effect(() => {
		void current;
		ringed?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	});
</script>

<div class="tree">
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the page's arrow keys move through the tree) -->
	<svg width={drawn.width} height={drawn.height} role="img" aria-label="The moves, as a tree">
		{#each { length: Math.floor((drawn.width / STEP - 1) / 10) } as _, k (k)}
			<text class="number" x={x(10 * (k + 1))} y={TOP - 5}>{10 * (k + 1)}</text>
		{/each}
		{#each drawn.placed as { node, column, row } (node)}
			{@const parent = node.parent && drawn.where.get(node.parent)}
			{#if parent}<path class="link" d={link(column, row, parent.row)} />{/if}
		{/each}
		{#each drawn.placed as { node, column, row } (node)}
			{@const cx = x(column)}
			{@const cy = y(row)}
			<g class="move" onclick={() => onselect(node)}>
				<!-- A larger target than the dot, for a finger. -->
				<circle class="target" {cx} {cy} r={STEP / 2} />
				{#if node === current}<circle class="current" bind:this={ringed} {cx} {cy} r={DOT + 3.5} />{/if}
				{#if !node.move}
					<rect class="start" x={cx - DOT} y={cy - DOT} width={2 * DOT} height={2 * DOT} rx="2" />
				{:else if node.move.kind === 'pass'}
					<circle class="pass" {cx} {cy} r={DOT - 1} />
				{:else}
					<!-- Black moves first, and the sides take turns, so odd moves are Black's. -->
					<circle class={column % 2 === 1 ? 'black' : 'white'} {cx} {cy} r={DOT} />
				{/if}
				{#if commented.has(node)}<circle class="said" cx={cx + DOT} cy={cy - DOT} r="2.5" />{/if}
			</g>
		{/each}
	</svg>
</div>

<style>
	.tree {
		max-height: 12rem;
		overflow: auto;
		border-radius: 0.75rem;
		background: var(--panel);
	}

	svg {
		display: block;
	}

	.number {
		fill: var(--ink-quiet);
		font-size: 10px;
		text-anchor: middle;
	}

	.link {
		fill: none;
		stroke: var(--ink-quiet);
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

	.black,
	.white,
	.start,
	.pass {
		stroke: var(--ink-quiet);
		stroke-width: 1;
	}

	.black {
		fill: var(--black-stone);
	}

	.white {
		fill: var(--white-stone);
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

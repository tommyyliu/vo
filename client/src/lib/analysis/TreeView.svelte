<script lang="ts">
	// Each line has its own row, with a dot for a move, a square for a setup, and a small dot
	// for a note. Every tenth move carries its number. Pressing a node selects it.
	import { layout, type TreeNode } from './tree';

	let {
		root,
		current,
		/** Changes whenever a move goes into the tree or is taken out: the tree itself isn't watched. */
		shape,
		/** The moves something is said about. */
		commented,
		onselect
	}: {
		root: TreeNode;
		current: TreeNode;
		shape: number;
		commented: ReadonlySet<TreeNode>;
		onselect: (node: TreeNode) => void;
	} = $props();

	const COLUMN_STEP = 22;
	/** Room for a number above a dot, even where two lines have numbers in the same column. */
	const ROW_STEP = 32;
	const DOT = 6.5;
	const FIRST_ROW = 27;

	const drawn = $derived.by(() => {
		void shape;
		const { placed, rows, columns } = layout(root);
		const where = new Map(placed.map((p) => [p.node, p]));
		return { placed, where, width: columns * COLUMN_STEP, height: FIRST_ROW + (rows - 1) * ROW_STEP + COLUMN_STEP / 2 };
	});

	const x = (column: number) => column * COLUMN_STEP + COLUMN_STEP / 2;
	const y = (row: number) => FIRST_ROW + row * ROW_STEP;

	/** The link from a node's parent to it: along the row, or down from the parent and across. */
	function link(column: number, row: number, parentRow: number): string {
		const [px, py, cx, cy] = [x(column - 1), y(parentRow), x(column), y(row)];
		if (row === parentRow) return `M${px} ${py}H${cx}`;
		return `M${px} ${py}V${cy - ROW_STEP}L${cx} ${cy}`;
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
		{#each drawn.placed as { node, column, row } (node)}
			{@const parent = node.parent && drawn.where.get(node.parent)}
			{#if parent}<path class="link" d={link(column, row, parent.row)} />{/if}
		{/each}
		{#each drawn.placed as { node, column, row, moveNumber } (node)}
			{@const cx = x(column)}
			{@const cy = y(row)}
			<g class="move" onclick={() => onselect(node)}>
				<!-- A larger target than the dot, for a finger. -->
				<circle class="target" {cx} {cy} r={COLUMN_STEP / 2} />
				{#if node.action?.kind === 'move' && moveNumber % 10 === 0}
					<text class="number" x={cx} y={cy - 12}>{moveNumber}</text>
				{/if}
				{#if node === current}<circle class="current" bind:this={ringed} {cx} {cy} r={DOT + 3.5} />{/if}
				{#if !node.action || node.action.kind === 'setup'}
					<rect class="start" x={cx - DOT} y={cy - DOT} width={2 * DOT} height={2 * DOT} rx="2" />
				{:else if node.action.kind === 'note'}
					<circle class="start" {cx} {cy} r={DOT / 2} />
				{:else if node.action.move.kind === 'pass'}
					<circle class="pass" {cx} {cy} r={DOT - 1} />
				{:else}
					<circle class={node.action.move.color === 'B' ? 'black' : 'white'} {cx} {cy} r={DOT} />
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

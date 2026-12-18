<script lang="ts">
	// A lesson's page, shared by the rules lesson and the problems: back to the lessons and each step
	// by its number, then what the page gives, set out the same on both. The board as big as the screen
	// is tall, with its balance beside it, and a column beside them: the steps, the words, what to do,
	// and how it went. On a narrow screen one column, the board between what to do and how it went.
	import type { Snippet } from 'svelte';

	let {
		up,
		steps,
		current,
		href,
		words,
		task,
		board,
		after
	}: {
		/** Where the back link goes, and its name. */
		up: { readonly href: string; readonly label: string };
		/** Each step's name, for its number's label. */
		steps: readonly string[];
		/** The step shown, from 1. */
		current: number;
		/** The address of step `number`, from 1. */
		href: (number: number) => string;
		/** The step's heading and idea. */
		words: Snippet;
		/** What to do. */
		task: Snippet;
		/** The board, in a `.board-room`, and what goes beside it, in a `.balance-room`. */
		board: Snippet;
		/** How it went, and the buttons. */
		after: Snippet;
	} = $props();
</script>

<div class="lesson">
	<div class="words">
		<nav aria-label="Steps" class="steps">
			<a href={up.href} class="up">{up.label}</a>
			<ol>
				{#each steps as title, i (i)}
					<li>
						<a href={href(i + 1)} aria-label="{i + 1}: {title}" aria-current={i + 1 === current ? 'step' : undefined}>{i + 1}</a>
					</li>
				{/each}
			</ol>
		</nav>
		{@render words()}
	</div>

	<div class="task">{@render task()}</div>

	<div class="play">{@render board()}</div>

	<div class="after">{@render after()}</div>
</div>

<style>
	/* One column: the words, what to do, the board, and how it went. */
	.lesson {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas:
			'words'
			'task'
			'play'
			'after';
		gap: var(--space-3);
	}

	.words {
		grid-area: words;
	}

	.task {
		grid-area: task;
	}

	.play {
		grid-area: play;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		column-gap: var(--space-3);
	}

	.after {
		grid-area: after;
		display: grid;
		gap: var(--space-3);
	}

	.after :global(p) {
		margin: 0;
	}

	.play :global(.board-room) {
		padding: var(--ring-room);
	}

	/* As wide as the balance, whether it's shown or not. */
	.play :global(.balance-room) {
		display: flex;
		width: 0.875rem;
	}

	.words :global(h1) {
		margin-bottom: var(--space-2);
	}

	/* The steps: back to the lessons, then each step by its number, this one filled. */
	.steps {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-bottom: var(--space-4);
	}

	.up {
		color: var(--ink-quiet);
		font-weight: 600;
		text-decoration: none;
	}

	.up::before {
		content: '‹ ';
	}

	.up:hover {
		color: var(--ink);
	}

	.steps ol {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps li a {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: var(--round);
		color: var(--ink-quiet);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		text-decoration: none;
	}

	.steps li a:hover {
		background: var(--panel);
		color: var(--ink);
	}

	.steps li a[aria-current='step'] {
		background: var(--primary);
		color: var(--on-primary);
	}

	.after :global(.verdict) {
		font-weight: 600;
	}

	.after :global(.tick) {
		margin-right: var(--space-2);
	}

	/* A wide screen: the board as big as the screen is tall, less the site's header and the page's
	   margins (app.css, main) and the room round the board; the column beside it, its words at the
	   top and what to do below them. */
	@media (min-width: 50rem) {
		.lesson {
			--board: calc(100svh - var(--header-height) - var(--space-4) - var(--space-5) - 2 * var(--ring-room));
			grid-template-columns: minmax(0, max-content) 22rem;
			grid-template-rows: auto auto 1fr;
			grid-template-areas:
				'play words'
				'play task'
				'play after';
			justify-content: center;
			column-gap: var(--space-5);
			row-gap: var(--space-4);
		}

		.play {
			align-self: start;
			grid-template-columns: minmax(0, max-content) auto;
		}

		.play :global(.board-room) {
			width: calc(var(--board) + 2 * var(--ring-room));
			max-width: 100%;
		}

		.after {
			align-content: start;
		}
	}
</style>

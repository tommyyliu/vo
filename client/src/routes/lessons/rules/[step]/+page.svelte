<script lang="ts">
	// One step of the rules lesson (#lib/lessons/rulesLesson.ts): its idea, a board that shows it, and
	// something to do there, played as LessonPlay has it (#lib/lessons/lessonPlay.svelte.ts). The board
	// as big as the screen is tall, with its balance beside it where the step counts land, and a
	// column beside them: the steps, the idea, what to do, how it went, and the buttons. On a narrow
	// screen one column, the board between what to do and how it went.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import type { Point, Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import { LessonPlay } from '#lib/lessons/lessonPlay.svelte.ts';
	import { RULES_LESSON } from '#lib/lessons/rulesLesson.ts';
	import { SIDE_NAME } from '#lib/words.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const look = siteLook();
	let rules = $state.raw<Rules | null>(null);
	let aiming = $state.raw<Aiming | null>(null);
	let failed = $state('');
	let notice = $state.raw<{ text: string } | null>(null);

	const step = $derived(RULES_LESSON[data.number - 1]!);
	const next = $derived(data.number < RULES_LESSON.length ? data.number + 1 : null);
	/** The step being played: a new one for each step, once the rules have come. */
	const play = $derived(rules && new LessonPlay(rules, step));
	// An answer still on its way belongs to the step it was for.
	$effect(() => {
		const playing = play;
		return () => playing?.stop();
	});

	const model = $derived(play && boardModel(play.board));
	const scene = $derived(model && boardScene(model));
	const aimDrawn = $derived(model && aiming?.drawnOn(model));
	/** What the other side last did, when it passed: the board doesn't show a pass. */
	const passed = $derived.by(() => {
		const move = play?.board.last?.move;
		return move?.kind === 'pass' && move.color !== play?.you ? `${SIDE_NAME[move.color]} passed.` : null;
	});

	onMount(start);

	async function start(): Promise<void> {
		failed = '';
		try {
			rules = await loadRules();
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
			return;
		}
		aiming = new Aiming(rules);
	}

	function onaim(at: Point | null): void {
		if (model) aiming?.aimAt(model, at);
	}

	function onplay(at: Point): void {
		if (model) aiming?.play(model, at, (aim) => play?.place(aim), (why) => (notice = { text: why }));
	}
</script>

<svelte:head>
	<title>{step.title} · Rules · Vo</title>
</svelte:head>

<div class="lesson">
	<div class="words">
		<nav aria-label="Steps" class="steps">
			<a href="/lessons" class="up">Rules</a>
			<ol>
				{#each RULES_LESSON as { title }, i (title)}
					<li>
						<a
							href="/lessons/rules/{i + 1}"
							aria-label="{i + 1}: {title}"
							aria-current={i + 1 === data.number ? 'step' : undefined}>{i + 1}</a
						>
					</li>
				{/each}
			</ol>
		</nav>
		<h1>{step.title}</h1>
		<p class="idea">{step.idea}</p>
	</div>

	<div class="task">
		<Decision><p>{step.task}</p></Decision>
	</div>

	<div class="play">
		{#if failed}
			<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
		{:else if !play || !model || !scene}
			<p>Loading the rules…</p>
		{:else}
			{@const { position, analysis } = model}
			<div class="board-room">
				<BoardView
					{scene}
					look={look.current}
					aim={aimDrawn?.drawing ?? null}
					{notice}
					turn={play.yourTurn ? play.you : null}
					onaim={play.yourTurn ? onaim : undefined}
					onplay={play.yourTurn ? onplay : undefined}
				/>
			</div>
			<!-- Its room kept on every step, so the board stands in the same place on each. -->
			<div class="balance-room">
				{#if step.balance}
					<Balance
						score={analysis.score}
						aimed={aimDrawn?.board.analysis.score ?? null}
						komi={position.komi}
						bottom={play.you}
						look={look.current}
					/>
				{/if}
			</div>
		{/if}
	</div>

	{#if play}
		{@const { verdict } = play}
		<div class="after">
			{#if verdict}
				<p class="verdict" role="status">
					{#if 'done' in verdict}<span class="tick" aria-hidden="true">✓</span>{verdict.done}{:else}{verdict.failed}{/if}
				</p>
			{:else if passed}
				<p role="status">{passed}</p>
			{/if}
			<div class="actions">
				{#if verdict && 'done' in verdict}
					{#if next}
						<a class="button primary" href="/lessons/rules/{next}">Next: {RULES_LESSON[next - 1]!.title}</a>
					{:else}
						<a class="button primary" href="/play/bot?size=9">Play the bot</a>
					{/if}
				{:else if verdict}
					<button class="primary" onclick={() => play.restart()}>Try again</button>
				{:else}
					{#if step.passing}
						<button disabled={!play.yourTurn} onclick={() => play.pass()}>Pass</button>
					{/if}
					{#if play.board.position !== step.start}
						<button class="plain" onclick={() => play.restart()}>Start over</button>
					{/if}
				{/if}
			</div>
		</div>
	{/if}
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

	.after p {
		margin: 0;
	}

	.board-room {
		padding: var(--ring-room);
	}

	/* As wide as the balance, whether it's shown or not. */
	.balance-room {
		display: flex;
		width: 0.875rem;
	}

	h1 {
		margin-bottom: var(--space-2);
	}

	.idea {
		margin: 0;
		font-size: 1.0625rem;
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

	.verdict {
		font-weight: 600;
	}

	.tick {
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

		.board-room {
			width: calc(var(--board) + 2 * var(--ring-room));
			max-width: 100%;
		}

		.after {
			align-content: start;
		}
	}
</style>

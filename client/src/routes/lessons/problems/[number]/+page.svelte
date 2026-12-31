<script lang="ts">
	// One problem of Simple Life and Death (#lib/problems/problems.ts): its board and what to do, set
	// out as every lesson is (#lib/lessons/LessonLayout.svelte). Under construction: nothing answers or
	// judges yet, so the board takes stones of either side in turn (#lib/problems/freePlay.svelte.ts),
	// to try things on, taken back one by one or all at once. A question's answer is kept back until
	// it's asked for.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import UnderConstruction from '#lib/UnderConstruction.svelte';
	import { soundMove } from '#lib/board/sounds.ts';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import type { Point, Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import LessonLayout from '#lib/lessons/LessonLayout.svelte';
	import { FreePlay } from '#lib/problems/freePlay.svelte.ts';
	import { PROBLEMS, SET_NAME } from '#lib/problems/problems.ts';
	import { SIDE_NAME } from '#lib/words.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const look = siteLook();
	let rules = $state.raw<Rules | null>(null);
	let aiming = $state.raw<Aiming | null>(null);
	let failed = $state('');
	let notice = $state.raw<{ text: string } | null>(null);
	/** The problems whose answers have been shown, by number. */
	let shown = $state<Record<number, true>>({});

	const problem = $derived(PROBLEMS[data.number - 1]!);
	const next = $derived(data.number < PROBLEMS.length ? data.number + 1 : null);
	/** The board being tried on: a new one for each problem, once the rules have come. */
	const play = $derived(rules && new FreePlay(rules, problem.start));

	const model = $derived(play && boardModel(play.board));
	const scene = $derived(model && boardScene(model));
	const aimDrawn = $derived(model && aiming?.drawnOn(model));
	const toMove = $derived(play?.board.position.toMove ?? 'B');
	/** What was last done, when it was a pass: the board doesn't show one. */
	const passed = $derived.by(() => {
		const move = play?.board.last?.move;
		return move?.kind === 'pass' ? `${SIDE_NAME[move.color]} passed.` : null;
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
		if (!model || !play || play.ended) return;
		aiming?.play(
			model,
			at,
			(aim) => {
				play?.place(aim);
				void soundMove(aim.step);
			},
			(why) => (notice = { text: why })
		);
	}
</script>

<svelte:head>
	<title>Problem {data.number} · {SET_NAME} · Vo</title>
</svelte:head>

<LessonLayout
	up={{ href: '/lessons', label: 'Lessons' }}
	steps={PROBLEMS.map(({ task }) => task)}
	current={data.number}
	href={(number) => `/lessons/problems/${number}`}
>
	{#snippet words()}
		<p class="set">{SET_NAME} <UnderConstruction /></p>
		<h1>Problem {data.number}</h1>
	{/snippet}

	{#snippet task()}
		<Decision><p>{problem.task}</p></Decision>
		{#if problem.answer}
			{#if shown[data.number]}
				<p class="answer" role="status">{problem.answer}</p>
			{:else}
				<div class="actions task-actions">
					<button onclick={() => (shown[data.number] = true)}>Show the answer</button>
				</div>
			{/if}
		{/if}
	{/snippet}

	{#snippet board()}
		{#if failed}
			<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
		{:else if !play || !model || !scene}
			<p>Loading the rules…</p>
		{:else}
			<div class="board-room">
				<BoardView
					{scene}
					placement={model}
					look={look.current}
					aim={aimDrawn?.drawing ?? null}
					{notice}
					turn={play.ended ? null : toMove}
					onaim={play.ended ? undefined : onaim}
					onplay={play.ended ? undefined : onplay}
				/>
			</div>
			<div class="balance-room"></div>
		{/if}
	{/snippet}

	{#snippet after()}
		{#if play}
			<p role="status">
				{#if play.ended}Both passed: it's over. Undo to play on.{:else}{#if passed}{passed}{/if}
					{SIDE_NAME[toMove]} to play.{/if}
			</p>
			<div class="actions">
				<button disabled={!play.moved} onclick={() => play.undo()}>Undo</button>
				<button disabled={play.ended} onclick={() => play.pass()}>Pass</button>
				<button class="plain" disabled={!play.moved} onclick={() => play.restart()}>Start over</button>
				{#if next}<a class="button primary" href="/lessons/problems/{next}">Next problem</a>{/if}
			</div>
			<p class="quiet small">
				Nothing answers or checks your moves yet: play both sides to try things out.
			</p>
		{/if}
	{/snippet}
</LessonLayout>

<style>
	/* The set's name over the problem's, with its badge. */
	.set {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin: 0 0 var(--space-2);
		color: var(--ink-quiet);
		font-weight: 600;
	}

	/* A question's button, or its answer, under it. */
	.task-actions {
		margin-top: var(--space-3);
	}

	.answer {
		margin: var(--space-3) 0 0;
		font-weight: 600;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	.small {
		font-size: 0.875rem;
	}
</style>

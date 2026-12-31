<script lang="ts">
	// One step of the rules lesson (#lib/lessons/rulesLesson.ts): its idea, a board that shows it, and
	// something to do there, played as LessonPlay has it (#lib/lessons/lessonPlay.svelte.ts), set out
	// as every lesson is (#lib/lessons/LessonLayout.svelte), the balance beside the board where the
	// step counts land.
	import { onMount } from 'svelte';
	import Decision from '#lib/Decision.svelte';
	import Balance from '#lib/board/Balance.svelte';
	import { soundMove } from '#lib/board/sounds.ts';
	import BoardView from '#lib/board/BoardView.svelte';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { boardModel, boardScene } from '#lib/board/model.ts';
	import type { Point, Rules } from '#lib/board/rules.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import LessonLayout from '#lib/lessons/LessonLayout.svelte';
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
	const play = $derived(rules && new LessonPlay(rules, step, soundMove));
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

<LessonLayout
	up={{ href: '/lessons', label: 'Rules' }}
	steps={RULES_LESSON.map(({ title }) => title)}
	current={data.number}
	href={(number) => `/lessons/rules/${number}`}
>
	{#snippet words()}
		<h1>{step.title}</h1>
		<p class="idea">{step.idea}</p>
	{/snippet}

	{#snippet task()}
		<Decision><p>{step.task}</p></Decision>
	{/snippet}

	{#snippet board()}
		{#if failed}
			<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
		{:else if !play || !model || !scene}
			<p>Loading the rules…</p>
		{:else}
			{@const { position, analysis } = model}
			<div class="board-room">
				<BoardView
					{scene}
					placement={model}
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
	{/snippet}

	{#snippet after()}
		{#if play}
			{@const { verdict } = play}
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
		{/if}
	{/snippet}
</LessonLayout>

<style>
	.idea {
		margin: 0;
		font-size: 1.0625rem;
	}
</style>

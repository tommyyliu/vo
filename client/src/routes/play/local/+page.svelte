<script lang="ts">
	// Two people at one screen: a whole game in this browser, refereed by the rules running here.
	// Nothing reaches the server, and a refresh starts a new game.
	import { onMount } from 'svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { defaultLook, followSystemLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim, type BoardModel } from '#lib/board/model.ts';
	import { pressed } from '#lib/board/play.ts';
	import { boardOf, emptyPosition, isStep, type Point, type Rules, type Step } from '#lib/board/rules.ts';
	import { SIDE_NAME, ending, percent } from '#lib/words.ts';

	const SIZES = [9, 13, 19];

	let rules: Rules;
	let aimer: Aimer;
	let model = $state.raw<BoardModel | null>(null);
	let finished = $state(false);
	let aimed = $state.raw<Aim | null>(null);
	let notice = $state.raw<{ text: string } | null>(null);
	let failed = $state('');
	let look = $state.raw(defaultLook(false));

	const scene = $derived(model && boardScene(model));
	const aim = $derived.by(() => {
		if (!aimed || !model) return null;
		const after = aimer.after(aimed);
		return { after: boardScene(after), marks: aimMarks(aimed, model, after) };
	});

	onMount(() => {
		start();
		return followSystemLook((systemLook) => (look = systemLook));
	});

	async function start(): Promise<void> {
		failed = '';
		try {
			rules = await loadRules();
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
			return;
		}
		aimer = createAimer(rules);
		newGame();
	}

	function newGame(): void {
		// The size the front page chose, from the link: ?size=13. 9 when there's none.
		const asked = Number(new URLSearchParams(location.search).get('size'));
		const size = SIZES.includes(asked) ? asked : 9;
		const position = emptyPosition(radiusForSize(size), komiForSize(size));
		model = boardModel(boardOf(rules, position));
		finished = false;
		aimed = null;
	}

	function onaim(at: Point | null): void {
		aimed = at && model && !finished ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!model || finished) return;
		const press = pressed(aimer, model, at);
		if ('refusal' in press) notice = { text: press.refusal };
		else advance(press.aim.step, aimer.after(press.aim));
	}

	function pass(): void {
		if (!model || finished) return;
		const result = rules.play(model.position, { kind: 'pass' });
		if (isStep(result)) advance(result, boardModel(boardOf(rules, result.after, result)));
	}

	function advance(step: Step, after: BoardModel): void {
		model = after;
		finished = step.finished;
		aimed = null;
	}
</script>

<svelte:head>
	<title>Play on this device · Vo</title>
</svelte:head>

<h1>Play on this device</h1>

{#if failed}
	<p>Couldn't load the rules: {failed}. <button onclick={start}>Try again</button></p>
{:else if !model || !scene}
	<p>Loading the rules…</p>
{:else}
	{@const { position, analysis } = model}
	<div class="game">
		<div class="game-board">
			<BoardView
				{scene}
				{look}
				{aim}
				{notice}
				turn={finished ? null : position.toMove}
				onaim={finished ? undefined : onaim}
				onplay={finished ? undefined : onplay}
			/>
		</div>
		<div class="game-status">
			<p>Black {percent(analysis.score.B)} · White {percent(analysis.score.W)} + {percent(position.komi)} komi</p>
			{#if finished}
				<p>
					<strong>{ending({ endedBy: 'passes', winner: analysis.winner, margin: analysis.margin }, SIDE_NAME)}.</strong>
					<button class="primary" onclick={newGame}>New game</button>
				</p>
			{:else}
				<p>
					{SIDE_NAME[position.toMove]} to play{#if position.passes > 0}, after {SIDE_NAME[position.toMove === 'B' ? 'W' : 'B']} passed{/if}.
					<button onclick={pass}>Pass</button>
				</p>
			{/if}
		</div>
	</div>
{/if}

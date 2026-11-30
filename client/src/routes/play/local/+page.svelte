<script lang="ts">
	// Two people at one screen: a whole game in this browser, refereed by the rules running here.
	// Nothing reaches the server, and a refresh starts a new game.
	import { onMount } from 'svelte';
	import BoardView from '#lib/board/BoardView.svelte';
	import { createAimer, type Aimer } from '#lib/board/aimer.ts';
	import { komiForSize, loadRules, radiusForSize } from '#lib/board/load.ts';
	import { defaultLook } from '#lib/board/looks.ts';
	import { aimMarks, boardModel, boardScene, type Aim, type BoardModel } from '#lib/board/model.ts';
	import { countedAsPass, emptyPosition, isStep, type Point, type Rules, type Step } from '#lib/board/rules.ts';

	const SIZE = 9;
	const NAME = { B: 'Black', W: 'White' } as const;
	/** Why a press played nothing. From the spike. */
	const NO_ROOM = 'No stone fits there.';
	const TAKEN_BACK = 'That stone would be taken straight back. To pass, press Pass.';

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
		const dark = matchMedia('(prefers-color-scheme: dark)');
		const follow = () => (look = defaultLook(dark.matches));
		follow();
		dark.addEventListener('change', follow);
		start();
		return () => dark.removeEventListener('change', follow);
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
		const position = emptyPosition(radiusForSize(SIZE), komiForSize(SIZE));
		model = boardModel({ position, analysis: rules.analyze(position) });
		finished = false;
		aimed = null;
	}

	function onaim(at: Point | null): void {
		aimed = at && model && !finished ? aimer.at(model, at) : null;
	}

	function onplay(at: Point): void {
		if (!model || finished) return;
		const a = aimer.at(model, at);
		if (!a) {
			notice = { text: NO_ROOM };
		} else if (countedAsPass(a.step)) {
			// The rules would count it as a pass; a pass is made on purpose, with Pass.
			notice = { text: TAKEN_BACK };
		} else {
			advance(a.step, aimer.after(a));
		}
	}

	function pass(): void {
		if (!model || finished) return;
		const result = rules.play(model.position, { kind: 'pass' });
		if (isStep(result)) advance(result, boardModel(result));
	}

	function advance(step: Step, after: BoardModel): void {
		model = after;
		finished = step.finished;
		aimed = null;
	}

	const pct = (share: number) => `${+(100 * share).toFixed(1)}%`;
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
		<BoardView
			{scene}
			{look}
			{aim}
			{notice}
			turn={finished ? null : position.toMove}
			onaim={finished ? undefined : onaim}
			onplay={finished ? undefined : onplay}
		/>
		<p>Black {pct(analysis.score.B)} · White {pct(analysis.score.W)} + {pct(position.komi)} komi</p>
		{#if finished}
			<p>
				<strong>{analysis.winner ? `${NAME[analysis.winner]} wins by ${pct(analysis.margin)}.` : 'A tie.'}</strong>
				<button onclick={newGame}>New game</button>
			</p>
		{:else}
			<p>
				{NAME[position.toMove]} to play{#if position.passes > 0}, after {NAME[position.toMove === 'B' ? 'W' : 'B']} passed{/if}.
				<button onclick={pass}>Pass</button>
			</p>
		{/if}
	</div>
{/if}

<p><a href="/">Home</a></p>

<style>
	.game {
		width: min(100%, 75vh);
	}
</style>

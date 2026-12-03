<script lang="ts">
	// A friend's link: for accepting it, and only that. Whoever opens it while its maker waits sees
	// who's asking and the game, one Accept, and below it what Voronoi Go is, for someone who's never
	// heard of it. Its maker waits on Play, so the link sends them there; a link someone accepted
	// opens its game, to play or to watch; and one whose maker isn't waiting any more, or cancelled
	// it, sends its friend to Play, which says so.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import SampleGlance from '#lib/board/SampleGlance.svelte';
	import { acceptChallenge, getChallenge, type Challenge } from '#lib/live/challenges.ts';
	import { ApiRefusal } from '#lib/live/api.ts';
	import { rating, STANDARD_CLOCK } from '#lib/words.ts';

	const id = page.params.id ?? '';

	let challenge = $state.raw<Challenge | null>(null);
	let busy = $state(false);
	let error = $state('');

	onMount(load);

	/** Looks the link up, and shows it to its friend, or goes where it leads now. */
	async function load(): Promise<void> {
		try {
			const shown = await getChallenge(id);
			if (shown.game !== null) toGame(shown.game);
			else if (shown.yours) goto(shown.status === 'cancelled' ? '/' : `/?link=${id}`, { replace: true });
			else if (shown.status !== 'open') gone(shown);
			else challenge = shown;
		} catch (e) {
			fail(e);
		}
	}

	function toGame(game: number): void {
		goto(`/game/${game}`, { replace: true });
	}

	/** To Play, which says who isn't waiting any more. */
	function gone(shown: Challenge): void {
		goto('/', { replace: true, state: { gone: shown.challenger.name } });
	}

	function fail(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
		busy = false;
	}

	async function accept(): Promise<void> {
		busy = true;
		error = '';
		try {
			const { game } = await acceptChallenge(id);
			toGame(game);
		} catch (e) {
			// Its maker left, or cancelled it, since it was opened.
			if (challenge && e instanceof ApiRefusal && (e.kind === 'notWaiting' || e.kind === 'cancelled')) gone(challenge);
			else fail(e);
		}
	}
</script>

<svelte:head>
	<title>A game of Voronoi Go · Vo</title>
</svelte:head>

<div class="card">
	{#if challenge}
		<h1>
			<!-- The name alone: a guest's tag would loom at this size, and the card says it's casual. -->
			{challenge.challenger.name}
			{#if challenge.rating}<span class="rating">{rating(challenge.rating)}</span>{/if}
			wants to play
		</h1>
		<dl>
			<dt>Board</dt>
			<dd>Size {challenge.size}</dd>
			<dt>Clock</dt>
			<dd>{STANDARD_CLOCK}</dd>
		</dl>
		<p class="quiet">A casual game: it won't count towards a rating.</p>
		<button class="primary" onclick={accept} disabled={busy}>Accept</button>
		{#if error}<p role="alert">{error}</p>{/if}
		<div class="newcomer">
			<SampleGlance px={96} />
			<p>
				<strong>New to Voronoi Go?</strong> It's Go on a smooth board: a stone goes anywhere it fits, and your
				land is the part of the board nearer your stones than theirs.
			</p>
		</div>
	{:else if error}
		<p role="alert">{error}</p>
	{:else}
		<p class="quiet">Loading…</p>
	{/if}
</div>

<style>
	/* One card, in the middle of a wide screen; the page itself on a phone. */
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		max-width: 30rem;
		margin-inline: auto;
	}

	@media (min-width: 40rem) {
		.card {
			margin-top: var(--space-5);
			padding: var(--space-5);
			border: 1px solid var(--line);
			border-radius: 1.25rem;
			background: color-mix(in oklab, var(--field) 55%, var(--page));
		}
	}

	h1 {
		margin: 0;
		font-size: clamp(1.75rem, 1.25rem + 2vw, 2.25rem);
	}

	.rating {
		color: var(--ink-quiet);
	}

	/* The game as facts, each a name and its value. */
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: var(--space-2) var(--space-4);
		margin: 0;
	}

	dt {
		color: var(--ink-quiet);
	}

	dd {
		margin: 0;
		font-weight: 600;
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	/* Accept, the width of the card. */
	button.primary {
		min-height: 3.25rem;
	}

	/* For someone new: set off below Accept, out of a regular's way. */
	.newcomer {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-2);
		padding-top: var(--space-4);
		border-top: 1px solid var(--line);
		color: var(--ink-quiet);
		font-size: 0.9375rem;
	}

	.newcomer strong {
		color: var(--ink);
	}
</style>

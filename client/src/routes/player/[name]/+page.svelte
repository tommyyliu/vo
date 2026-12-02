<script lang="ts">
	// A player's profile, guest or account: who they are, their record at each size, the games
	// they're playing now, each one to watch, and their finished games, newest first, each one to
	// review. Older games come a page at a time, with More.
	import { page } from '$app/state';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import type { GameSummary, Profile } from '#lib/live/wire.ts';
	import { SIDE_NAME, outcome, rating } from '#lib/words.ts';

	const name = $derived(page.params.name ?? '');
	let profile = $state.raw<Profile | null>(null);
	/** Finished games shown so far: the first page, and every one More has brought. */
	let games = $state.raw<GameSummary[]>([]);
	let more = $state(false);
	let failed = $state('');
	let fetching = $state(false);
	/** The record at every size together. */
	const total = $derived(
		profile?.record.reduce((sum, r) => ({ won: sum.won + r.won, lost: sum.lost + r.lost, tied: sum.tied + r.tied }), {
			won: 0,
			lost: 0,
			tied: 0
		})
	);

	// Again whenever the name changes: following an opponent's name stays on this page.
	$effect(() => {
		const asked = name;
		profile = null;
		failed = '';
		const stop = new AbortController();
		call<Profile>('GET', `/players/${encodeURIComponent(asked)}`, undefined, stop.signal).then(
			(found) => {
				profile = found;
				games = found.games;
				more = found.more;
			},
			(e) => {
				if (!stop.signal.aborted) failed = e instanceof Error ? e.message : String(e);
			}
		);
		return () => stop.abort();
	});

	/** The next page of finished games, after the last one shown. */
	async function showMore(): Promise<void> {
		const last = games.at(-1);
		if (!last || fetching) return;
		fetching = true;
		const asked = name;
		try {
			const next = await call<Profile>('GET', `/players/${encodeURIComponent(asked)}?before=${last.id}`);
			// Another player's profile may have opened meanwhile.
			if (asked !== name) return;
			games = [...games, ...next.games];
			more = next.more;
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
		} finally {
			fetching = false;
		}
	}

	/** A day, in the reader's words for it: the year only when it isn't this one. */
	function date(ms: number): string {
		const day = new Date(ms);
		const year = day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
		return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year });
	}

	/** The day they arrived, with its year always. */
	const since = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
</script>

<svelte:head>
	<title>{profile?.player.name ?? name} · Vo</title>
</svelte:head>

<div class="profile">
	{#if failed}
		<p role="alert">{failed}</p>
	{:else if !profile}
		<p>Loading…</p>
	{:else}
		{@const { player, record, playing } = profile}
		<h1><Name {player} /></h1>
		<p class="quiet">Playing since {since(profile.joined)}</p>

		{#if profile.ratings.length}
			<h2>Ratings</h2>
			<table>
				<thead><tr><th>Size</th><th>Rating</th></tr></thead>
				<tbody>
					{#each profile.ratings as { size, rating: at } (size)}
						<tr><td>{size}</td><td>{rating(at)}</td></tr>
					{/each}
				</tbody>
			</table>
			<p class="quiet">At 10+10. A question mark means it isn't settled yet.</p>
		{/if}

		<h2>Record</h2>
		{#if record.length}
			<table>
				<thead><tr><th>Size</th><th>Won</th><th>Lost</th><th>Tied</th></tr></thead>
				<tbody>
					{#each record as { size, won, lost, tied } (size)}
						<tr><td>{size}</td><td>{won}</td><td>{lost}</td><td>{tied}</td></tr>
					{/each}
					{#if record.length > 1 && total}
						<tr class="total"><td>All</td><td>{total.won}</td><td>{total.lost}</td><td>{total.tied}</td></tr>
					{/if}
				</tbody>
			</table>
		{:else}
			<p class="quiet">No games played to the end yet.</p>
		{/if}

		{#if playing.length}
			<h2>Playing now</h2>
			<ul class="games">
				{#each playing as game (game.id)}
					<li>
						<span>Size {game.size}, as {SIDE_NAME[game.side]}, against <Name player={game.opponent} link /></span>
						<a href="/game/{game.id}">Watch</a>
					</li>
				{/each}
			</ul>
		{/if}

		<h2>Games</h2>
		{#if games.length}
			<table>
				<thead><tr><th>Date</th><th>Size</th><th class="side">Side</th><th>Opponent</th><th>Result</th><th></th></tr></thead>
				<tbody>
					{#each games as game (game.id)}
						<tr>
							<td class="day">{date(game.started)}</td>
							<td>{game.size}</td>
							<td class="side">{SIDE_NAME[game.side]}</td>
							<td><Name player={game.opponent} link /></td>
							<td>{game.result && outcome(game.result, game.side)}</td>
							<td><a href="/analysis?game={game.id}">Review</a></td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if more}<button class="plain" onclick={showMore} disabled={fetching}>More</button>{/if}
		{:else}
			<p class="quiet">No finished games yet.</p>
		{/if}
	{/if}
</div>

<style>
	.profile {
		max-width: 44rem;
		margin-inline: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		align-items: start;
	}

	h1,
	h2,
	p {
		margin: 0;
	}

	h1 {
		font-size: 2rem;
	}

	h2 {
		margin-top: var(--space-3);
		font-size: 1.25rem;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th {
		color: var(--ink-quiet);
		font-weight: 500;
		font-size: 0.875rem;
		text-align: left;
	}

	th,
	td {
		padding: var(--space-1) var(--space-3) var(--space-1) 0;
		border-bottom: 1px solid var(--line);
	}

	.day {
		white-space: nowrap;
	}

	/* On a phone, the side goes: of all the columns, a row can most easily do without it. */
	@media (max-width: 30rem) {
		.side {
			display: none;
		}
	}

	.total td {
		font-weight: 600;
	}

	.games {
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.games li {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		padding-block: var(--space-1);
		border-bottom: 1px solid var(--line);
	}
</style>

<script lang="ts">
	// The ladder: everyone whose rating at a size is settled, strongest first, size 13 unless the
	// address asks for another (/ladder?size=9). A rating still provisional, or unsettled again by
	// time away, isn't on it. Your own row, if you're on it, stands out.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import type { Ladder } from '#lib/live/wire.ts';
	import { rating } from '#lib/words.ts';

	const SIZES = [9, 13, 19];

	let size = $state(13);
	let ladder = $state.raw<Ladder | null>(null);
	let failed = $state('');

	onMount(() => {
		const asked = Number(new URLSearchParams(location.search).get('size'));
		if (SIZES.includes(asked)) size = asked;
		show();
	});

	/** The ladder at the size chosen, the address saying which. */
	async function show(): Promise<void> {
		const at = size;
		// Nothing of another size stays up while this one loads.
		ladder = null;
		failed = '';
		try {
			const answer = await call<Ladder>('GET', `/ladder?size=${at}`);
			// A choice made since wins, whether this answer is a ladder or a failure.
			if (at === size) ladder = answer;
		} catch (e) {
			if (at === size) failed = e instanceof Error ? e.message : String(e);
		}
	}

	function choose(): void {
		goto(`?size=${size}`, { replace: true, shallow: true });
		show();
	}
</script>

<svelte:head>
	<title>Ladder · Vo</title>
</svelte:head>

<div class="ladder">
	<h1>Ladder</h1>
	<fieldset class="choices">
		<legend class="visually-hidden">Board size</legend>
		<div class="segments">
			{#each SIZES as choice (choice)}
				<label><input type="radio" bind:group={size} value={choice} onchange={choose} /> {choice}</label>
			{/each}
		</div>
	</fieldset>
	<p class="quiet">Ratings at 10+10 on a board this size. Players appear once their rating is settled.</p>

	{#if failed}
		<p role="alert">{failed}</p>
	{:else if !ladder}
		<p>Loading…</p>
	{:else if ladder.players.length}
		<table>
			<thead><tr><th>Rank</th><th>Player</th><th>Rating</th></tr></thead>
			<tbody>
				{#each ladder.players as { player, rating: at }, rank (player.name)}
					<tr class:you={me.player?.name === player.name}>
						<td>{rank + 1}</td>
						<td><Name {player} link /></td>
						<td>{rating(at)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="quiet">Nobody's rating at size {ladder.size} is settled yet. It takes a few rated games.</p>
	{/if}
</div>

<style>
	.ladder {
		max-width: var(--text-width);
		margin-inline: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	h1,
	p {
		margin: 0;
	}

	h1 {
		font-size: 2rem;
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

	.you td {
		background: var(--panel);
		font-weight: 600;
	}
</style>

<script lang="ts">
	// The front door, one click from a game: online with whoever's around, with a friend sent a
	// link, or two people at this screen, all on the board size chosen at the top. Below, who
	// this browser plays as.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Name from '#lib/live/Name.svelte';
	import PlayOnline from '#lib/live/PlayOnline.svelte';
	import { primeChime } from '#lib/live/chime.ts';
	import { makeChallenge, type ColorChoice } from '#lib/live/challenges.ts';
	import { logOut, me, whoAmI } from '#lib/live/me.svelte.ts';

	const SIZES = [9, 13, 19];
	const COLORS: { value: ColorChoice; label: string }[] = [
		{ value: 'random', label: 'Random' },
		{ value: 'B', label: 'Black' },
		{ value: 'W', label: 'White' }
	];

	let size = $state(9);
	let color = $state<ColorChoice>('random');
	let making = $state(false);
	let error = $state('');

	onMount(whoAmI);

	async function playAFriend(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		making = true;
		error = '';
		// Readied by this press, for when the friend accepts while the link's tab is hidden.
		primeChime();
		try {
			const { id } = await makeChallenge(size, color);
			await goto(`/c/${id}`);
		} catch (e) {
			show(e);
			making = false;
		}
	}

	/** Shows what went wrong. */
	function show(e: unknown): void {
		error = e instanceof Error ? e.message : String(e);
	}
</script>

<svelte:head>
	<title>Vo · Voronoi Go</title>
</svelte:head>

<h1>Vo</h1>

<fieldset>
	<legend>Board size</legend>
	{#each SIZES as choice (choice)}
		<label><input type="radio" bind:group={size} value={choice} /> {choice}</label>
	{/each}
</fieldset>

<!-- Once it's known who this browser plays as, so the lobby isn't joined twice over. -->
{#if me.known}
	<PlayOnline {size} />
{/if}

<h2>Play a friend</h2>
<form onsubmit={playAFriend}>
	<fieldset>
		<legend>You play</legend>
		{#each COLORS as choice (choice.value)}
			<label><input type="radio" bind:group={color} value={choice.value} /> {choice.label}</label>
		{/each}
	</fieldset>
	<p><button disabled={making}>Make a link</button> to send your friend.</p>
</form>

<h2>Same device</h2>
<p>Two people taking turns at this screen. <a href="/play/local?size={size}">Start a game</a></p>

{#if me.player && !me.player.guest}
	<p>Signed in as <Name player={me.player} /> · <button onclick={() => logOut().catch(show)}>Log out</button></p>
{:else if me.known}
	<p>
		{#if me.player}Playing as <Name player={me.player} /> ·{/if}
		<a href="/signup">Sign up</a> · <a href="/login">Log in</a>
	</p>
{/if}
{#if error}<p>{error}</p>{/if}

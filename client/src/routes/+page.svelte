<script lang="ts">
	import { onMount } from 'svelte';

	let name = $state<string | null>(null);
	let checked = $state(false);
	let error = $state('');

	onMount(async () => {
		const res = await fetch('/api/me');
		if (res.ok) name = (await res.json()).name;
		checked = true;
	});

	async function logOut() {
		error = '';
		const res = await fetch('/api/logout', { method: 'POST' });
		if (res.ok) name = null;
		else error = await res.text();
	}
</script>

<svelte:head>
	<title>Vo · Voronoi Go</title>
</svelte:head>

<h1>Vo</h1>

<p><a href="/play/local">Play on this device</a></p>

{#if name}
	<p>Signed in as {name} · <button onclick={logOut}>Log out</button></p>
{:else if checked}
	<p><a href="/signup">Sign up</a> · <a href="/login">Log in</a></p>
{/if}
{#if error}<p>{error}</p>{/if}

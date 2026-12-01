<script lang="ts">
	// What every page sits in: a header with the way home and who this browser plays as, the page,
	// and a footer.
	import '../app.css';
	import { onMount } from 'svelte';
	import Name from '#lib/live/Name.svelte';
	import { logOut, me, whoAmI } from '#lib/live/me.svelte.ts';

	let { children } = $props();

	let error = $state('');

	// Asked once for the whole site, so pages find `me` ready, or about to be.
	onMount(whoAmI);

	async function leave(): Promise<void> {
		error = '';
		try {
			await logOut();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<div class="site">
	<header>
		<a href="/" class="home">Vo</a>
		<nav aria-label="Account">
			{#if me.player && !me.player.guest}
				Signed in as <Name player={me.player} /> · <button onclick={leave}>Log out</button>
			{:else if me.known}
				{#if me.player}Playing as <Name player={me.player} /> ·{/if}
				<a href="/signup">Sign up</a> · <a href="/login">Log in</a>
			{/if}
			{#if error}<span role="alert">{error}</span>{/if}
		</nav>
	</header>

	<main>
		{@render children()}
	</main>

	<footer>
		<small>Vo · Voronoi Go</small>
	</footer>
</div>

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--space-3);
	}

	.home {
		font-weight: bold;
	}

	footer {
		padding-block: var(--space-3);
	}
</style>

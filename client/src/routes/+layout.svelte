<script lang="ts">
	// What every page sits in: a header with the way home and who this browser plays as, then the
	// page.
	import '@fontsource-variable/figtree';
	import '@fontsource-variable/space-grotesk';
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
				<span class="who">Signed in as <strong><Name player={me.player} link /></strong></span>
				<button class="plain" onclick={leave}>Log out</button>
			{:else if me.known}
				{#if me.player}<span class="who">Playing as <strong><Name player={me.player} link /></strong></span>{/if}
				<a href="/login">Log in</a>
				<a class="button" href="/signup">Sign up</a>
			{/if}
			{#if error}<span role="alert">{error}</span>{/if}
		</nav>
	</header>

	<main>
		{@render children()}
	</main>
</div>

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding-block: var(--space-3);
	}

	.home {
		font-family: var(--display);
		font-size: 1.75rem;
		font-weight: 700;
		letter-spacing: -0.04em;
		line-height: 1;
		text-decoration: none;
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
		font-size: 0.9375rem;
	}

	.who {
		color: var(--ink-quiet);
	}

	.who strong {
		color: var(--ink);
		font-weight: 600;
	}
</style>

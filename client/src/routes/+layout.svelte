<script lang="ts">
	// What every page sits in: a header with the site's pages and who this browser plays as, then
	// the page.
	import '@fontsource-variable/figtree';
	import '@fontsource-variable/space-grotesk';
	import '../app.css';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import SchemeToggle from '#lib/SchemeToggle.svelte';
	import Name from '#lib/live/Name.svelte';
	import { logOut, me, whoAmI } from '#lib/live/me.svelte.ts';
	import { scheme } from '#lib/scheme.svelte.ts';
	import { signInLink } from '#lib/live/signingIn.ts';

	let { children } = $props();

	let error = $state('');

	/** The site's pages, each with whether an address belongs to it. Play's own are under /play/, with the slash: /player is a profile's. */
	const PAGES = [
		{ href: '/', label: 'Play', owns: (path: string) => path === '/' || path.startsWith('/play/') },
		{ href: '/watch', label: 'Watch', owns: (path: string) => path === '/watch' },
		{ href: '/ladder', label: 'Ladder', owns: (path: string) => path === '/ladder' },
		{ href: '/analysis', label: 'Analysis', owns: (path: string) => path === '/analysis' }
	];

	/** Whether the page is a game, online or at one screen, whose board takes all the room the screen has, so the site widens for it. */
	const wide = $derived(page.url.pathname.startsWith('/game/') || page.url.pathname === '/play/local');

	// Asked once for the whole site, so pages find `me` ready, or about to be.
	onMount(whoAmI);
	// The system's light or dark, followed for the whole site, for as long as it's open.
	onMount(() => scheme.follow());

	async function leave(): Promise<void> {
		error = '';
		try {
			await logOut();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<div class="site" class:wide>
	<header>
		<a href="/" class="home">Vo</a>
		<nav aria-label="Pages" class="pages">
			{#each PAGES as { href, label, owns } (href)}
				<a {href} aria-current={owns(page.url.pathname) ? 'page' : undefined}>{label}</a>
			{/each}
		</nav>
		<nav aria-label="Account" class="account">
			{#if me.player && !me.player.guest}
				<span class="who"><span class="said">Signed in as</span> <strong><Name player={me.player} link /></strong></span>
				<button class="plain" onclick={leave}>Log out</button>
			{:else if me.known}
				{#if me.player}<span class="who"><span class="said">Playing as</span> <strong><Name player={me.player} link /></strong></span>{/if}
				<a href={signInLink('/login', page.url)}>Log in</a>
				<a class="button" href={signInLink('/signup', page.url)}>Sign up</a>
			{/if}
			{#if error}<span role="alert">{error}</span>{/if}
		</nav>
		<SchemeToggle />
	</header>

	<main>
		{@render children()}
	</main>
</div>

<style>
	header {
		min-height: var(--header-height);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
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

	/* The account sits at the far end, whatever room the pages leave. */
	.account {
		margin-left: auto;
	}

	.pages a {
		color: var(--ink-quiet);
		font-weight: 500;
		text-decoration: none;
	}

	.pages a:hover,
	.pages a[aria-current='page'] {
		color: var(--ink);
	}

	.pages a[aria-current='page'] {
		text-decoration: underline;
		text-decoration-thickness: 2px;
		text-underline-offset: 0.35em;
	}

	/* On a phone the name says it alone. */
	@media (max-width: 32rem) {
		.said {
			display: none;
		}
	}

	.who {
		color: var(--ink-quiet);
	}

	.who strong {
		color: var(--ink);
		font-weight: 600;
	}
</style>

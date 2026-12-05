<script lang="ts">
	// What every page sits in: a header with the site's pages and a round button for you (who this
	// browser plays as, signing in or out, and the colours), then the page. One row on any screen.
	import '@fontsource-variable/figtree';
	import '@fontsource-variable/space-grotesk';
	import '../app.css';
	import { page } from '$app/state';
	import type { RouteId } from '$app/types';
	import { onMount } from 'svelte';
	import YouMenu from '#lib/YouMenu.svelte';
	import { whoAmI } from '#lib/live/me.svelte.ts';
	import { scheme } from '#lib/scheme.svelte.ts';

	let { children } = $props();

	/**
	 * The site's pages, each with the routes it counts as its own, by SvelteKit's route ids, so a route
	 * belongs to a page by name, never by how its address happens to start. A route that's none of
	 * theirs, such as a profile, lights none of them.
	 */
	const PAGES: readonly { href: string; label: string; routes: readonly RouteId[] }[] = [
		{ href: '/', label: 'Play', routes: ['/', '/play/local', '/play/bot'] },
		{ href: '/watch', label: 'Watch', routes: ['/watch'] },
		{ href: '/ladder', label: 'Ladder', routes: ['/ladder'] },
		{ href: '/analysis', label: 'Analysis', routes: ['/analysis'] }
	];

	/**
	 * The games, online or at one screen, and reviews, whose board takes all the room the screen has,
	 * so the site widens for them.
	 */
	const WIDE: readonly RouteId[] = ['/game/[id]', '/play/local', '/play/bot', '/review/[key]'];
	const wide = $derived(page.route.id !== null && WIDE.includes(page.route.id));

	// Asked once for the whole site, so pages find `me` ready, or about to be.
	onMount(whoAmI);
	// The system's light or dark, followed for the whole site, for as long as it's open.
	onMount(() => scheme.follow());
</script>

<div class="site" class:wide>
	<header>
		<a href="/" class="home">Vo</a>
		<nav aria-label="Pages" class="pages">
			{#each PAGES as { href, label, routes } (href)}
				<a {href} aria-current={page.route.id !== null && routes.includes(page.route.id) ? 'page' : undefined}>{label}</a>
			{/each}
		</nav>
		<YouMenu />
	</header>

	<main>
		{@render children()}
	</main>
</div>

<style>
	header {
		height: var(--header-height);
		display: flex;
		align-items: center;
		gap: var(--space-4);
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
		align-items: center;
		gap: var(--space-4);
		font-size: 0.9375rem;
	}

	/* On a phone everything closes up, to fit one row. */
	@media (max-width: 30rem) {
		header,
		nav {
			gap: var(--space-3);
		}
	}

	/* And closer still on the narrowest, down to 320 pixels. */
	@media (max-width: 22.5rem) {
		header,
		nav {
			gap: var(--space-2);
		}

		.home {
			font-size: 1.5rem;
		}

		nav {
			font-size: 0.875rem;
		}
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
</style>

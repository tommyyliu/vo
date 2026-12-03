<script lang="ts">
	// The header's light or dark button: each press steps to the next choice, the system's, light,
	// then dark, and its icon shows the one on. What the choice is and does is #lib/scheme.svelte.ts's.
	import { SCHEME_CHOICES, scheme, type SchemeChoice } from './scheme.svelte';

	const NAME: Record<SchemeChoice, string> = { system: 'as the system', light: 'light', dark: 'dark' };

	const next = $derived(SCHEME_CHOICES[(SCHEME_CHOICES.indexOf(scheme.choice) + 1) % SCHEME_CHOICES.length]);
	const said = $derived(`Colours: ${NAME[scheme.choice]}. Press for ${NAME[next]}.`);
</script>

<button class="plain" aria-label={said} title={said} onclick={() => scheme.choose(next)}>
	<svg viewBox="0 0 24 24" aria-hidden="true">
		{#if scheme.choice === 'system'}
			<!-- A screen, light on one side and dark on the other: as the device says. -->
			<rect x="3" y="4" width="18" height="12.5" rx="2" />
			<path d="M12 16.5V20M8 20h8" />
			<path d="M21 6v8.5a2 2 0 0 1-2 2H6.5L19 4a2 2 0 0 1 2 2z" class="filled" />
		{:else if scheme.choice === 'light'}
			<!-- A sun. -->
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
		{:else}
			<!-- A moon. -->
			<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
		{/if}
	</svg>
</button>

<style>
	button {
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		justify-content: center;
		border-radius: 50%;
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.filled {
		fill: currentColor;
		stroke: none;
	}
</style>

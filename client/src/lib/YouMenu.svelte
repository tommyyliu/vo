<script lang="ts">
	// The header's round button for you, and what it opens: who this browser plays as, the way to an
	// account (Sign up and Log in) or out of one, and the colours. On a wide screen your name sits on
	// the button, beside the circle, so a guest sees who they play as without a press.
	//
	// What it opens is a panel of links and choices, not a menu of commands, so it's a disclosure: the
	// button says whether it's open, and the panel follows it in the page's order. It closes on Escape,
	// on a press outside it, and on going to another page.
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Name from './live/Name.svelte';
	import { logOut, me } from './live/me.svelte';
	import { signInLink } from './live/signingIn';
	import { SCHEME_CHOICES, scheme, type SchemeChoice } from './scheme.svelte';

	const CHOICE_NAME: Record<SchemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };

	const panelId = $props.id();
	let open = $state(false);
	let error = $state('');
	let you: HTMLElement;
	let button: HTMLButtonElement;

	const account = $derived(!!me.player && !me.player.guest);

	afterNavigate(() => (open = false));

	/** Closes on a press anywhere but the button and its panel. */
	function pressed(event: PointerEvent): void {
		if (open && !you.contains(event.target as Node)) open = false;
	}

	/** Closes on Escape, and gives the button back its focus, so the keyboard is where it was. */
	function key(event: KeyboardEvent): void {
		if (open && event.key === 'Escape') {
			open = false;
			button.focus();
		}
	}

	async function leave(): Promise<void> {
		error = '';
		try {
			await logOut();
			open = false;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<svelte:window onpointerdown={pressed} onkeydown={key} />

<div class="you" bind:this={you}>
	<button
		bind:this={button}
		class="plain"
		aria-expanded={open}
		aria-controls={panelId}
		aria-label={me.player ? `You: ${me.player.name}` : 'You'}
		onclick={() => (open = !open)}
	>
		{#if me.player}<span class="name">{me.player.name}</span>{/if}
		<span class="circle">
			<!-- A person, head and shoulders. -->
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" /><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" /></svg>
		</span>
	</button>

	<div class="panel" id={panelId} hidden={!open}>
		{#if me.player}
			<section>
				<p class="quiet">{account ? 'Signed in as' : 'Playing as'}</p>
				<p class="who"><Name player={me.player} link /></p>
				{#if !account}<p class="quiet">A guest: your games are casual.</p>{/if}
			</section>
		{/if}
		{#if me.known}
			<section class="actions">
				{#if account}
					<button onclick={leave}>Log out</button>
				{:else}
					<a class="button primary" href={signInLink('/signup', page.url)}>Sign up</a>
					<a class="button" href={signInLink('/login', page.url)}>Log in</a>
				{/if}
				{#if error}<p role="alert">{error}</p>{/if}
			</section>
		{/if}
		<section>
			<fieldset class="choices colours">
				<legend>Colours</legend>
				<div class="segments">
					{#each SCHEME_CHOICES as choice (choice)}
						<label>
							<input type="radio" name="{panelId}-colours" checked={scheme.choice === choice} onchange={() => scheme.choose(choice)} />
							{CHOICE_NAME[choice]}
						</label>
					{/each}
				</div>
			</fieldset>
		</section>
	</div>
</div>

<style>
	.you {
		position: relative;
		margin-left: auto;
	}

	.you > button {
		gap: var(--space-3);
		min-height: 0;
		padding: 0;
		background: none;
		font-weight: 600;
	}

	.circle {
		display: grid;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		border: 2px solid var(--ink);
		border-radius: 50%;
	}

	.you > button:hover .circle,
	.you > button[aria-expanded='true'] .circle {
		background: var(--panel);
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	/* On a phone the button is the circle alone: the pages need the row. */
	@media (max-width: 40rem) {
		.name {
			display: none;
		}
	}

	.panel {
		position: absolute;
		top: calc(100% + var(--space-2));
		right: 0;
		z-index: 10;
		width: min(20rem, calc(100vw - 2 * var(--space-3)));
		padding: var(--space-3) var(--space-3) var(--space-3);
		border: 1px solid var(--line);
		border-radius: 1.25rem;
		background: color-mix(in oklab, var(--field) 55%, var(--page));
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.12);
		font-size: 0.9375rem;
	}

	.panel[hidden] {
		display: none;
	}

	section + section {
		margin-top: var(--space-3);
		padding-top: var(--space-3);
		border-top: 1px solid var(--line);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	.who {
		margin-block: var(--space-1);
		font-weight: 600;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	/* The colours: the word, then the three choices beside it. */
	.colours {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	/* A floated legend is laid out like any other element, so it can sit in the row beside the choices. */
	.colours legend {
		float: left;
		padding: 0;
		font-weight: 500;
	}

	.colours .segments label {
		padding: 0.3rem 0.8rem;
		font-size: 0.875rem;
	}
</style>

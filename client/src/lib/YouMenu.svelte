<script lang="ts">
	// The header's button for you, and what it opens. The button is your cells (./Cells.svelte), with
	// your name beside them on a wide screen. It opens on your cells and name, the name a link to your
	// profile; then, for an account, Log out at the end of that row, or for a guest, Sign up and Log
	// in below it; then the colours; then experiments, such as a board that zooms
	// (./board/boardSettings.svelte.ts).
	//
	// The button shows the name this browser last played as until the server says who it is now, so
	// the name doesn't pop in a moment after every page. Only the button does: everything else waits
	// for the server.
	//
	// What it opens is a panel of links and choices, not a menu of commands, so it's a disclosure: the
	// button says whether it's open, and the panel follows it in the page's order. It closes on Escape,
	// on a press outside it, and on going to another page.
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Cells from './Cells.svelte';
	import PlayerBanner from './live/PlayerBanner.svelte';
	import { logOut, me } from './live/me.svelte';
	import { signInLink } from './live/signingIn';
	import { primeBoardSounds, silenceBoard } from './board/sounds';
	import { boardSettings } from './board/boardSettings.svelte';
	import { SCHEME_CHOICES, scheme, type SchemeChoice } from './scheme.svelte';

	const CHOICE_NAME: Record<SchemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };
	/** Each choice's icon, as one path on a 24-unit square: a screen, a sun, a moon. */
	const CHOICE_ICON: Record<SchemeChoice, string> = {
		system: 'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 20h8M12 16v4',
		light:
			'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
		dark: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'
	};

	const panelId = $props.id();
	let open = $state(false);
	let error = $state('');
	let you: HTMLElement;
	let button: HTMLButtonElement;

	const account = $derived(!!me.player && !me.player.guest);

	/** Where this browser keeps the name it last played as. */
	const REMEMBERED = 'vo.me';
	/** The name this browser last played as, read once the page is running. */
	let remembered = $state<string | null>(null);
	onMount(() => (remembered = localStorage.getItem(REMEMBERED)));
	// Kept up to date whenever the server says who this browser is.
	$effect(() => {
		if (!me.known) return;
		if (me.player) localStorage.setItem(REMEMBERED, me.player.name);
		else localStorage.removeItem(REMEMBERED);
	});
	/** The name the button shows: the server's once it's known, the remembered one until then. */
	const name = $derived(me.known ? (me.player?.name ?? null) : remembered);

	afterNavigate(() => (open = false));

	// A remembered opt-in still needs a gesture on this page. Capture the press
	// before the board handles it, including the release of a touch.
	$effect(() => {
		if (!boardSettings.sounds) return;
		window.addEventListener('pointerdown', primeBoardSounds, true);
		window.addEventListener('pointerup', primeBoardSounds, true);
		window.addEventListener('keydown', primeBoardSounds, true);
		return () => {
			window.removeEventListener('pointerdown', primeBoardSounds, true);
			window.removeEventListener('pointerup', primeBoardSounds, true);
			window.removeEventListener('keydown', primeBoardSounds, true);
			silenceBoard();
		};
	});

	function setSounds(on: boolean): void {
		boardSettings.setSounds(on);
		if (on) primeBoardSounds();
	}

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
		class:named={!!name}
		aria-expanded={open}
		aria-controls={panelId}
		aria-label={name ? `You: ${name}` : 'You'}
		onclick={() => (open = !open)}
	>
		{#if name}
			<span class="name">{name}</span>
			<Cells {name} size="2.125rem" />
		{:else}
			<!-- Someone who isn't anyone yet: a person, head and shoulders, where their cells will be. -->
			<span class="nobody">
				<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" /><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" /></svg>
			</span>
		{/if}
	</button>

	<div class="panel raised" id={panelId} hidden={!open}>
		{#if me.player}
			<div class="who">
				<PlayerBanner player={me.player} size="3rem" />
				{#if account}<button class="small" onclick={leave}>Log out</button>{/if}
			</div>
		{/if}
		{#if me.known && !account}
			<div class="actions">
				<a class="button primary" href={signInLink('/signup', page.url)}>Sign up</a>
				<a class="button" href={signInLink('/login', page.url)}>Log in</a>
			</div>
		{/if}
		{#if error}<p role="alert">{error}</p>{/if}
		<fieldset class="choices colours">
			<legend>Colours</legend>
			<div class="segments">
				{#each SCHEME_CHOICES as choice (choice)}
					<label>
						<input type="radio" name="{panelId}-colours" checked={scheme.choice === choice} onchange={() => scheme.choose(choice)} />
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d={CHOICE_ICON[choice]} /></svg>
						<span class="visually-hidden">{CHOICE_NAME[choice]}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<fieldset class="experimental">
			<legend>Experimental</legend>
			<label class="switch">
				<span>Zoomable board</span>
				<input type="checkbox" role="switch" checked={boardSettings.zoomable} onchange={(e) => boardSettings.setZoomable(e.currentTarget.checked)} />
			</label>
			<p class="hint">Scroll the mouse wheel over a board, or pinch it, to zoom in about that spot; drag two fingers to move about.</p>
			<label class="switch">
				<span>Tethered placement</span>
				<input type="checkbox" role="switch" checked={boardSettings.tether} onchange={(e) => boardSettings.setTether(e.currentTarget.checked)} />
			</label>
			<p class="hint">Click or drag from your stone to keep the next stone connected. Click it again or press Esc to release.</p>
			<label class="switch">
				<span>Board sounds</span>
				<input type="checkbox" role="switch" checked={boardSettings.sounds} onchange={(e) => setSounds(e.currentTarget.checked)} />
			</label>
			<p class="hint">Hear a soft pulse when a stone lands and a second sound when stones are captured.</p>
		</fieldset>
	</div>
</div>

<style>
	.you {
		position: relative;
		margin-left: auto;
	}

	/* The button: a circle round the cells, filled under the pointer; with a name beside them, a pill. */
	.you > button {
		gap: var(--space-2);
		min-height: 0;
		padding: var(--space-1);
	}

	.you > button.named {
		padding-left: var(--space-3);
	}

	.you > button[aria-expanded='true'] {
		background: var(--panel);
	}

	.nobody {
		display: grid;
		place-items: center;
		width: 2.125rem;
		height: 2.125rem;
		border-radius: 50%;
		background: var(--panel);
	}

	/* The person and the colours' icons: drawn in lines, in the text's colour. */
	.nobody svg,
	.colours svg {
		width: 1.125rem;
		height: 1.125rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* On a phone the button is the cells alone: the pages need the row. */
	@media (max-width: 40rem) {
		.you > button.named {
			padding-left: var(--space-1);
		}

		.name {
			display: none;
		}
	}

	.panel {
		position: absolute;
		top: calc(100% + var(--space-2));
		right: 0;
		z-index: 10;
		width: min(18rem, calc(100vw - 2 * var(--space-3)));
		max-height: calc(100dvh - 5rem);
		overflow-y: auto;
		padding: var(--space-3);
		border: 1px solid var(--line);
		border-radius: 1.25rem;
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.12);
		font-size: 0.9375rem;
	}

	.panel[hidden] {
		display: none;
	}

	/* Your cells and name, one link, and for an account Log out at the end of the row. A long name
	   wraps. */
	.who {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	button.small {
		flex: none;
		min-height: 2.25rem;
		margin-left: auto;
		padding-inline: 0.9rem;
		font-size: 0.875rem;
	}

	.who + .actions {
		margin-top: var(--space-3);
	}

	p[role='alert'] {
		margin: var(--space-2) 0 0;
	}

	/* The colours: the word, then the three icons beside it, under a line. */
	.colours {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin-top: var(--space-3);
		padding-top: var(--space-3);
		border-top: 1px solid var(--line);
	}

	/* A floated legend is laid out like any other element, so it can sit in the row beside the choices. */
	.colours legend {
		float: left;
		padding: 0;
		font-weight: 500;
	}

	/* Experiments: a heading, then each as a switch on a row, with what it does under it. */
	.experimental {
		display: grid;
		gap: var(--space-2);
		margin: var(--space-3) 0 0;
		padding: var(--space-3) 0 0;
		border: 0;
		border-top: 1px solid var(--line);
	}

	.experimental legend {
		float: left;
		padding: 0;
		font-weight: 500;
	}

	.switch {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.switch input {
		width: 1.125rem;
		height: 1.125rem;
		accent-color: var(--ink);
	}

	.hint {
		margin: 0;
		color: var(--ink-quiet);
		font-size: 0.8125rem;
	}

	.colours .segments label {
		display: grid;
		place-items: center;
		flex: none;
		padding: 0.4rem 0.6rem;
	}
</style>

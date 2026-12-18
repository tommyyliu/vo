<script lang="ts">
	// A game's settings, behind a small dial beside what they are: the board's size, by a slider, with
	// the way back to the standard size once another is chosen, and the clock. There's one clock for
	// now (Clock::STANDARD in server/src/games.rs), so it's said, not chosen; choices of it would go
	// here. The page says the settings beside the dial too, so they're seen without opening it.
	import Menu, { type MenuItem } from './Menu.svelte';
	import SizeSlider from './SizeSlider.svelte';
	import { STANDARD_SIZE } from './board/sizes';
	import { STANDARD_CLOCK } from './words';

	let {
		size = $bindable(),
		disabled = false,
		clock = true,
		/** Called once a new size is chosen: let go of on the slider, or the standard size again. */
		onchange
	}: {
		size: number;
		disabled?: boolean;
		/** Whether there's a clock to say: not on an analysis board, which has none. */
		clock?: boolean;
		onchange?: () => void;
	} = $props();

	const items: MenuItem[] = $derived(
		size === STANDARD_SIZE
			? []
			: [
					{
						label: `Back to the standard size, ${STANDARD_SIZE}`,
						onselect: () => {
							size = STANDARD_SIZE;
							onchange?.();
						}
					}
				]
	);
</script>

{#snippet dial()}
	<!-- A gear: eight teeth round a hole, filled as one shape. -->
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M9.17 5.16 L10.21 4.82 L10.44 2.12 L13.56 2.12 L13.79 4.82 L14.83 5.16 L15.81 5.66 L17.88 3.91 L20.09 6.12 L18.34 8.19 L18.84 9.17 L19.18 10.21 L21.88 10.44 L21.88 13.56 L19.18 13.79 L18.84 14.83 L18.34 15.81 L20.09 17.88 L17.88 20.09 L15.81 18.34 L14.83 18.84 L13.79 19.18 L13.56 21.88 L10.44 21.88 L10.21 19.18 L9.17 18.84 L8.19 18.34 L6.12 20.09 L3.91 17.88 L5.66 15.81 L5.16 14.83 L4.82 13.79 L2.12 13.56 L2.12 10.44 L4.82 10.21 L5.16 9.17 L5.66 8.19 L3.91 6.12 L6.12 3.91 L8.19 5.66ZM12 8.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4Z" /></svg>
{/snippet}

{#snippet settings()}
	<div class="settings">
		<p><strong>Size {size}</strong>{#if size === STANDARD_SIZE}&nbsp;<span class="quiet">· standard</span>{/if}</p>
		<SizeSlider bind:size {onchange} />
		{#if clock}<p class="time"><strong>Time</strong>&nbsp;<span class="quiet">· {STANDARD_CLOCK}, the only clock for now</span></p>{/if}
	</div>
{/snippet}

<Menu {items} header={settings} icon={dial} label={clock ? 'Game settings' : 'Change the board size'} align="start" {disabled} />

<style>
	svg {
		width: 1.375rem;
		height: 1.375rem;
		fill: currentColor;
	}

	.settings {
		width: min(18rem, calc(100vw - 4rem));
	}

	p {
		margin: 0 0 var(--space-1);
	}

	.time {
		margin: var(--space-2) 0 0;
		padding-top: var(--space-2);
		border-top: 1px solid var(--line);
	}

	.quiet {
		color: var(--ink-quiet);
	}
</style>

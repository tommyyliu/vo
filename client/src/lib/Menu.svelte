<script lang="ts">
	// A button that opens a short menu of things to do, such as a review's Rename and Delete: a ⋯,
	// unless it's given words of its own. Choosing one closes it, as do Escape, a press outside it,
	// and going to another page. Something that can't be undone is set apart in red. The menu is
	// placed against the window at its button's right edge, below it, or above it when there's no
	// room below, and kept there as anything scrolls, so a list that scrolls, as who's in a review
	// does, can't cut it off.
	import { afterNavigate } from '$app/navigation';
	import { tick } from 'svelte';

	export interface MenuItem {
		label: string;
		onselect: () => void;
		/** Whether it can't be undone, so it stands apart. */
		danger?: boolean;
	}

	let {
		items,
		label = 'More',
		text = '⋯'
	}: {
		items: readonly MenuItem[];
		/** What the button is called, to a screen reader. */
		label?: string;
		/** What the button says. */
		text?: string;
	} = $props();

	const menuId = $props.id();
	let open = $state(false);
	/** Where the open menu sits in the window: its top, and how far its right edge is from the window's. */
	let place = $state({ top: 0, right: 0 });
	let menu: HTMLElement;
	let button: HTMLButtonElement;
	let list: HTMLElement;

	/** Between the button and the menu, in CSS pixels. */
	const GAP = 8;

	afterNavigate(() => (open = false));

	// Open, it follows its button as the page, or a list, scrolls, and as the window changes size.
	$effect(() => {
		if (!open) return;
		addEventListener('scroll', placeIt, { capture: true });
		addEventListener('resize', placeIt);
		return () => {
			removeEventListener('scroll', placeIt, { capture: true });
			removeEventListener('resize', placeIt);
		};
	});

	/** Puts the menu at its button's right edge: below it, or above it if it would run past the window's bottom. */
	function placeIt(): void {
		const at = button.getBoundingClientRect();
		const tall = list.offsetHeight;
		const below = at.bottom + GAP;
		const top = below + tall > innerHeight && at.top - GAP - tall >= 0 ? at.top - GAP - tall : below;
		place = { top, right: innerWidth - at.right };
	}

	async function toggle(): Promise<void> {
		open = !open;
		// Placed once it's drawn, so its height is known.
		if (open) {
			await tick();
			placeIt();
		}
	}

	function pressed(event: PointerEvent): void {
		if (open && !menu.contains(event.target as Node)) open = false;
	}

	function key(event: KeyboardEvent): void {
		if (open && event.key === 'Escape') {
			open = false;
			button.focus();
		}
	}

	function choose(item: MenuItem): void {
		open = false;
		item.onselect();
	}
</script>

<svelte:window onpointerdown={pressed} onkeydown={key} />

<div class="menu" bind:this={menu}>
	<button
		bind:this={button}
		class="opener"
		aria-label={label}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={menuId}
		onclick={toggle}>{text}</button
	>
	<div bind:this={list} class="items raised" id={menuId} role="menu" hidden={!open} style:top="{place.top}px" style:right="{place.right}px">
		{#each items as item (item.label)}
			<button class="plain" class:danger={item.danger} role="menuitem" onclick={() => choose(item)}>{item.label}</button>
		{/each}
	</div>
</div>

<style>
	.opener {
		min-width: 2.75rem;
	}

	.items {
		position: fixed;
		z-index: 10;
		display: grid;
		min-width: 11rem;
		padding: var(--space-1);
		border: 1px solid var(--line);
		border-radius: 0.9rem;
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.12);
	}

	.items[hidden] {
		display: none;
	}

	.items button {
		justify-content: flex-start;
		min-height: 2.5rem;
		padding-inline: var(--space-3);
		border-radius: 0.6rem;
		font-weight: 500;
		white-space: nowrap;
	}

	.danger {
		color: var(--alert);
	}
</style>

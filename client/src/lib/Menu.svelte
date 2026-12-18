<script lang="ts">
	// A button that opens a short menu of things to do, such as a review's Rename and Delete: a ⋯,
	// unless it's given words of its own. Choosing one closes it, as do Escape, a press outside it,
	// and going to another page. Something that can't be undone is set apart in red. The menu is
	// placed against the window at one of its button's edges, its right unless it's to line up with
	// its left, below it, or above it when there's no room below, never past the window's sides, and
	// kept there as anything scrolls, so a list that scrolls, as who's in a review does, can't cut it
	// off. It can open on a header, above the things to do: whom they're about.
	import { afterNavigate } from '$app/navigation';
	import { tick, type Snippet } from 'svelte';

	export interface MenuItem {
		label: string;
		onselect: () => void;
		/** Whether it can't be undone, so it stands apart. */
		danger?: boolean;
	}

	let {
		items,
		label = 'More',
		text = '⋯',
		header,
		align = 'end',
		disabled = false,
		icon
	}: {
		items: readonly MenuItem[];
		/** What the button is called, to a screen reader. */
		label?: string;
		/** What the button says. */
		text?: string;
		/** First in the menu, above its items, set apart from them. */
		header?: Snippet;
		/** Which of its button's edges it lines up with: the right, `end`, or the left, `start`. */
		align?: 'start' | 'end';
		/** Whether it can't be opened for now. */
		disabled?: boolean;
		/** A drawing the button wears in place of its words, on no fill of its own until it's pointed at. */
		icon?: Snippet;
	} = $props();

	const menuId = $props.id();
	let open = $state(false);
	/** Where the open menu sits in the window: its top and left. */
	let place = $state({ top: 0, left: 0 });
	let menu: HTMLElement;
	let button: HTMLButtonElement;
	let list: HTMLElement;

	/** Between the button and the menu, and the least between the menu and the window's sides, in CSS pixels. */
	const GAP = 8;

	afterNavigate(() => (open = false));

	// Made unopenable while open, it closes.
	$effect(() => {
		if (disabled) open = false;
	});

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

	/** Puts the menu at its button's edge: below it, or above it if it would run past the window's bottom. */
	function placeIt(): void {
		const at = button.getBoundingClientRect();
		const { offsetWidth: wide, offsetHeight: tall } = list;
		const below = at.bottom + GAP;
		const top = below + tall > innerHeight && at.top - GAP - tall >= 0 ? at.top - GAP - tall : below;
		const left = align === 'start' ? at.left : at.right - wide;
		place = { top, left: Math.max(GAP, Math.min(left, innerWidth - GAP - wide)) };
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
		class:plain={!!icon}
		class:icon={!!icon}
		aria-label={label}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={menuId}
		{disabled}
		onclick={toggle}>{#if icon}{@render icon()}{:else}{text}{/if}</button
	>
	<div bind:this={list} class="items raised" id={menuId} role="menu" hidden={!open} style:top="{place.top}px" style:left="{place.left}px">
		{#if header}<div class="header" class:alone={items.length === 0}>{@render header()}</div>{/if}
		{#each items as item (item.label)}
			<button class="plain" class:danger={item.danger} role="menuitem" onclick={() => choose(item)}>{item.label}</button>
		{/each}
	</div>
</div>

<style>
	.opener {
		min-width: 2.75rem;
	}

	/* An icon's button: round, quiet until pointed at or open. */
	.opener.icon {
		width: 2.75rem;
		padding: 0;
		border-radius: 50%;
		color: var(--ink-quiet);
	}

	.opener.icon:hover,
	.opener.icon[aria-expanded='true'] {
		color: var(--ink);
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

	.header {
		padding: var(--space-2);
		margin-bottom: var(--space-1);
		border-bottom: 1px solid var(--line);
	}

	.header.alone {
		margin-bottom: 0;
		border-bottom: none;
	}
</style>

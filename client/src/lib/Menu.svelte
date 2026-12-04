<script lang="ts">
	// A button that opens a short menu of things to do, such as a review's Rename and Delete: a ⋯,
	// unless it's given words of its own. Choosing one closes it, as do Escape, a press outside it,
	// and going to another page. Something that can't be undone is set apart in red.
	import { afterNavigate } from '$app/navigation';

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
	let menu: HTMLElement;
	let button: HTMLButtonElement;

	afterNavigate(() => (open = false));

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
		onclick={() => (open = !open)}>{text}</button
	>
	<div class="items raised" id={menuId} role="menu" hidden={!open}>
		{#each items as item (item.label)}
			<button class="plain" class:danger={item.danger} role="menuitem" onclick={() => choose(item)}>{item.label}</button>
		{/each}
	</div>
</div>

<style>
	.menu {
		position: relative;
	}

	.opener {
		min-width: 2.75rem;
	}

	.items {
		position: absolute;
		top: calc(100% + var(--space-2));
		right: 0;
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

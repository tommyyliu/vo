<script lang="ts">
	// Who's in a review: their names on one line, a dot between, in the order they came, the host
	// marked. Who leads is the status line's to say. Names past the line's end are counted, "6 more",
	// which unfolds the line to them all, a crowd scrolling, and Fewer folds it again. Every name
	// opens the same menu: whose it is, their cells and name, a link to their profile; then, to the
	// host and to whoever leads, Hand the lead, and to the host, Remove from the review.
	import Menu, { type MenuItem } from '../Menu.svelte';
	import PlayerBanner from '../live/PlayerBanner.svelte';
	import type { PlayerName } from '../live/wire';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room }: { room: ReviewRoom } = $props();

	const people = $derived(room.here.people);
	const leader = $derived(room.here.leader);

	let list: HTMLUListElement;
	/** How many names don't fit on the first line, folded away or not. */
	let past = $state(0);
	let unfolded = $state(false);

	// Counted again whenever the names or the line's width change.
	$effect(() => {
		void people;
		const counting = new ResizeObserver(count);
		counting.observe(list);
		return () => counting.disconnect();
	});

	function count(): void {
		const names = [...list.children] as HTMLElement[];
		const first = names[0]?.offsetTop ?? 0;
		past = names.filter((name) => name.offsetTop > first).length;
		if (!past) unfolded = false;
	}

	/** What this page's player can do about someone here, besides seeing their profile: maybe nothing. */
	function choices(person: PlayerName): MenuItem[] {
		const items: MenuItem[] = [];
		const yours = person.name === room.you?.name;
		if ((room.hosting || room.leading) && person.name !== leader) {
			items.push({ label: 'Hand the lead', onselect: () => room.handLead(person.name) });
		}
		if (room.hosting && !yours) {
			items.push({
				label: 'Remove from the review',
				danger: true,
				onselect: () => {
					if (confirm(`Remove ${person.name} from this review? They can't come back into it.`)) room.remove(person.name);
				}
			});
		}
		return items;
	}

</script>

<section class="here" aria-label="Here">
	<ul bind:this={list} class:unfolded>
		{#each people as person (person.name)}
			<li>
				<Menu label="{person.name}: what to do" text={person.name} items={choices(person)} align="start">
					{#snippet header()}<PlayerBanner player={person} size="2.5rem" role="menuitem" />{/snippet}
				</Menu>
				{#if person.name === room.host?.name}<span class="quiet">host</span>{/if}
			</li>
		{/each}
	</ul>
	{#if past}
		<button class="plain more" aria-expanded={unfolded} onclick={() => (unfolded = !unfolded)}>{unfolded ? 'Fewer' : `${past} more`}</button>
	{/if}
</section>

<style>
	.quiet {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	.here {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
	}

	/* One line, folded; unfolded, as many as a crowd needs, up to a few before it scrolls. */
	ul {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		gap: 0 var(--space-2);
		min-width: 0;
		max-height: 2rem;
		margin: 0;
		padding: 0;
		overflow: hidden;
		list-style: none;
	}

	ul.unfolded {
		max-height: 8rem;
		overflow-y: auto;
	}

	/* As far from the name before it as from the next. */
	li:not(:last-child)::after {
		content: '·';
		margin-left: var(--space-1);
		color: var(--ink-quiet);
	}

	.more {
		flex: none;
		min-height: 2rem;
		padding-inline: var(--space-2);
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	li {
		display: flex;
		align-items: baseline;
		gap: var(--space-1);
		min-width: 0;
	}

	/* A name, as plain as text, its menu's button though it is. */
	li :global(.opener) {
		min-width: 0;
		max-width: 14rem;
		min-height: 2rem;
		padding: 0;
		overflow: hidden;
		background: none;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	li :global(.opener:hover) {
		text-decoration: underline;
	}
</style>

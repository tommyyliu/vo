<script lang="ts">
	// Who's in a review: their names on one line, a dot between, in the order they came, the host
	// marked. Who leads is the status line's to say. Names past the line's end are counted, "6 more",
	// which unfolds the line to them all, a crowd scrolling, and Fewer folds it again. To the host,
	// and to whoever leads, a name offers Hand the lead; to the host, Remove from the review too.
	// Anyone else's name is a link to their profile.
	import { goto } from '$app/navigation';
	import Menu, { type MenuItem } from '../Menu.svelte';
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

	/** What this page's player can do about someone here: see their profile, at least. */
	function choices(person: PlayerName): MenuItem[] {
		const items: MenuItem[] = [];
		const yours = person.name === room.you?.name;
		if ((room.hosting || room.leading) && person.name !== leader) {
			items.push({ label: 'Hand the lead', onselect: () => room.handLead(person.name) });
		}
		items.push({ label: 'Profile', onselect: () => goto(profile(person)) });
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

	const profile = (person: PlayerName) => `/player/${encodeURIComponent(person.name)}`;
</script>

<section class="here" aria-label="Here">
	<ul bind:this={list} class:unfolded>
		{#each people as person (person.name)}
			{@const items = choices(person)}
			<li>
				<!-- With nothing to do but see their profile, the name is the link to it. -->
				{#if items.length > 1}
					<Menu label="{person.name}: what to do" text={person.name} {items} />
				{:else}
					<a href={profile(person)}>{person.name}</a>
				{/if}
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

	li > a,
	li :global(.opener) {
		min-width: 0;
		max-width: 14rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	li :global(.opener) {
		min-height: 2rem;
		padding: 0;
		background: none;
	}

	li > a {
		line-height: 2rem;
		color: inherit;
		text-decoration: none;
	}

	li > a:hover,
	li :global(.opener:hover) {
		text-decoration: underline;
	}
</style>

<script lang="ts">
	// Who's in a review: their names, in the order they came, the host and whoever leads marked,
	// filling the card's width so a crowd fits before it scrolls. To the host, and to whoever leads, a
	// name offers Hand the lead; to the host, Remove from the review too. Anyone else's name is a
	// link to their profile. On a phone it folds to a line, how many and who leads, which opens it.
	import { goto } from '$app/navigation';
	import { MediaQuery } from 'svelte/reactivity';
	import Menu, { type MenuItem } from '../Menu.svelte';
	import type { PlayerName } from '../live/wire';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room }: { room: ReviewRoom } = $props();

	const narrow = new MediaQuery('(width < 50rem)');
	let unfolded = $state(false);

	const people = $derived(room.here.people);
	const leader = $derived(room.here.leader);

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

<section class="boxed here" aria-labelledby="here">
	<header>
		<h3 id="here">Here</h3>
		<span class="quiet">{people.length}{#if narrow.current && leader}&nbsp;· {leader} leads{/if}</span>
		{#if narrow.current}
			<button class="plain fold" aria-expanded={unfolded} onclick={() => (unfolded = !unfolded)}>{unfolded ? 'Fewer' : 'All'}</button>
		{/if}
	</header>
	{#if !narrow.current || unfolded}
		<ul>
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
					{#if person.name === leader}<span class="leads">leads</span>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	header {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	h3 {
		margin: 0;
		font: 700 1.25rem/1.2 var(--display);
	}

	.quiet {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	.fold {
		margin-left: auto;
		min-height: 2rem;
		font-size: 0.875rem;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		gap: var(--space-1) var(--space-2);
		max-height: 12rem;
		margin: var(--space-2) 0 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	li {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	li > a,
	li :global(.opener) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	li :global(.opener) {
		min-height: 2rem;
		padding-inline: var(--space-2);
		background: none;
	}

	li > a {
		padding-inline: var(--space-2);
		color: inherit;
		text-decoration: none;
	}

	li > a:hover {
		text-decoration: underline;
	}

	.leads {
		padding: 0 0.5rem;
		border-radius: var(--round);
		background: var(--primary);
		color: var(--on-primary);
		font-size: 0.75rem;
		font-weight: 600;
	}
</style>

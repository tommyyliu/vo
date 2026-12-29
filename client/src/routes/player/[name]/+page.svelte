<script lang="ts">
	// A player's profile, guest or account: their cells and name, and a line of when an account
	// joined and how many games they've won (a guest's tag says it's a guest). An account's rating at
	// each of the ladder's sizes, a card each, with the record there and their place on the ladder,
	// which opens it, if they're on it; a guest has none, and nothing says why. The games they're
	// playing now, each with its board and Watch. Then their finished games as rows, newest first,
	// each row opening the game, and older ones a page at a time with Show more. Then their reviews,
	// lately changed first, each opening it: their private ones too, to them alone.
	//
	// On your own, until you've confirmed your email address, a banner above everything asks you to,
	// every time, with a button to send the link again (server/src/confirming.rs).
	import { page } from '$app/state';
	import BoardGlance from '#lib/board/BoardGlance.svelte';
	import Cells from '#lib/Cells.svelte';
	import { loadRules } from '#lib/board/load.ts';
	import { glanceOf } from '#lib/board/marking.ts';
	import type { BoardScene } from '#lib/board/scene.ts';
	import { siteLook } from '#lib/board/siteLook.svelte.ts';
	import Name from '#lib/live/Name.svelte';
	import { call } from '#lib/live/api.ts';
	import { me } from '#lib/live/me.svelte.ts';
	import type { GameSummary, Profile, Side, Watching } from '#lib/live/wire.ts';
	import Stone from '#lib/Stone.svelte';
	import { outcome, rating } from '#lib/words.ts';

	const OTHER: Record<Side, Side> = { B: 'W', W: 'B' };
	const look = siteLook();

	const name = $derived(page.params.name ?? '');
	let profile = $state.raw<Profile | null>(null);
	/** Finished games shown so far: the first page, and every one More has brought. */
	let games = $state.raw<GameSummary[]>([]);
	let more = $state(false);
	let failed = $state('');
	let fetching = $state(false);
	/** The boards of the games they're playing, by game, and how many moves each has had. */
	let playingBoards = $state.raw(new Map<number, { scene: BoardScene; played: number }>());
	/** Whether another link has been asked for: 'sending', then 'sent', or what went wrong. */
	let resent = $state<'' | 'sending' | 'sent' | { failed: string }>('');

	/** Sends another link to confirm your email address. */
	async function sendAgain() {
		resent = 'sending';
		try {
			await call('POST', '/confirm/again');
			resent = 'sent';
		} catch (e) {
			resent = { failed: e instanceof Error ? e.message : String(e) };
		}
	}

	/** Their wins at every size together. */
	const won = $derived(profile?.record.reduce((sum, r) => sum + r.won, 0) ?? 0);

	// Again whenever the name changes: following an opponent's name stays on this page.
	$effect(() => {
		const asked = name;
		profile = null;
		playingBoards = new Map();
		failed = '';
		const stop = new AbortController();
		call<Profile>('GET', `/players/${encodeURIComponent(asked)}`, undefined, stop.signal).then(
			(found) => {
				profile = found;
				games = found.games;
				more = found.more;
				if (found.playing.length) drawPlaying(asked, found.playing);
			},
			(e) => {
				if (!stop.signal.aborted) failed = e instanceof Error ? e.message : String(e);
			}
		);
		return () => stop.abort();
	});

	/**
	 * Draws the boards of the games being played, from Watch's list of live games, once the rules
	 * have come to work out their land. Only pictures: without them, the games are listed alone.
	 */
	async function drawPlaying(asked: string, playing: GameSummary[]): Promise<void> {
		try {
			const [watching, rules] = await Promise.all([call<Watching>('GET', '/watch'), loadRules()]);
			if (asked !== name) return;
			const ids = new Set(playing.map((game) => game.id));
			const drawn = watching.live
				.filter((game) => ids.has(game.id))
				.map((game) => [game.id, { scene: glanceOf(rules, game.position, game.last, game.dead), played: game.played }] as const);
			playingBoards = new Map(drawn);
		} catch {
			// Listed without boards.
		}
	}

	/** The next page of finished games, after the last one shown. */
	async function showMore(): Promise<void> {
		const last = games.at(-1);
		if (!last || fetching) return;
		fetching = true;
		const asked = name;
		try {
			const next = await call<Profile>('GET', `/players/${encodeURIComponent(asked)}?before=${last.id}`);
			// Another player's profile may have opened meanwhile.
			if (asked !== name) return;
			games = [...games, ...next.games];
			more = next.more;
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
		} finally {
			fetching = false;
		}
	}

	/** A day, in the reader's words for it: the year only when it isn't this one. */
	function date(ms: number): string {
		const day = new Date(ms);
		const year = day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
		return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year });
	}

	/** The month they arrived. */
	const since = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

	/** A count of things, in words: "1 game", "64 games". */
	const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

	/** The line under their name: when an account joined, and how many games they've won, as far as
	    either applies. */
	const said = $derived.by(() => {
		if (!profile) return '';
		const joined = profile.player.guest ? '' : `Joined ${since(profile.joined)}`;
		const played = profile.finished ? `${count(profile.finished, 'game')}, ${won} won` : '';
		return [joined, played].filter(Boolean).join(' · ');
	});

	/** A place on the ladder: "1st", "2nd", "23rd", "11th". */
	function ordinal(n: number): string {
		const teen = n % 100 >= 11 && n % 100 <= 13;
		const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
		return `${n}${suffix}`;
	}
</script>

<svelte:head>
	<title>{profile?.player.name ?? name} · Vo</title>
</svelte:head>

{#if failed}
	<p role="alert">{failed}</p>
{:else if !profile}
	<p>Loading…</p>
{:else}
	{@const { player, record, playing } = profile}
	<div class="profile">
		{#if me.unconfirmed && me.player?.name === player.name}
			<section class="unconfirmed" aria-labelledby="unconfirmed-heading">
				<h2 id="unconfirmed-heading">Confirm your email address</h2>
				<p>
					We sent a link to <strong>{me.unconfirmed}</strong>. Open it to show the address is yours.
				</p>
				<div class="again">
					<button class="primary" onclick={sendAgain} disabled={resent === 'sending' || resent === 'sent'}>
						{resent === 'sent' ? 'Sent' : 'Send it again'}
					</button>
					{#if resent === 'sent'}
						<p role="status">A new link is on its way. Check your spam folder if it doesn't arrive.</p>
					{:else if typeof resent === 'object'}
						<p role="alert">{resent.failed}</p>
					{/if}
				</div>
			</section>
		{/if}
		<header>
			<Cells name={player.name} size="var(--cells)" />
			<div>
				<h1><Name {player} /></h1>
				{#if said}<p class="quiet">{said}</p>{/if}
			</div>
		</header>

		{#if playing.length}
			<section class="playing-now">
				<h2>Playing now</h2>
				<ul class="playing">
					{#each playing as game (game.id)}
						{@const drawn = playingBoards.get(game.id)}
						<li>
							{#if drawn}<BoardGlance scene={drawn.scene} look={look.current} px={72} />{:else}<div class="no-board"></div>{/if}
							<div class="about">
								<p class="who">
									vs <Stone side={OTHER[game.side]} />
									<strong><Name player={game.opponent} link /></strong>
									{#if game.opponentRating}<span class="quiet">{rating(game.opponentRating)}</span>{/if}
								</p>
								<p class="quiet">Size {game.size}{#if drawn}&nbsp;· {drawn.played === 0 ? 'No moves yet' : `Move ${drawn.played}`}{/if}</p>
							</div>
							<a class="button" href="/game/{game.id}">Watch</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if profile.ratings.length}
			<section class="ratings-area">
				<h2>Ratings</h2>
				<ul class="ratings">
					{#each profile.ratings as { size, rating: at, place } (size)}
						{@const here = record.find((r) => r.size === size)}
						<li>
							<span class="size">Size {size}</span>
							<span class="number" class:provisional={at.provisional}>{rating(at)}</span>
							{#if here}
								<span class="record wide">{here.won} won · {here.lost} lost{#if here.tied}&nbsp;· {here.tied} tied{/if}</span>
								<span class="record narrow">{here.won}–{here.lost}{#if here.tied}–{here.tied}{/if}</span>
							{/if}
							{#if place !== null}
								<a class="place" href="/ladder?size={size}"
									><span class="wide">{ordinal(place)} on the ladder</span><span class="narrow">{ordinal(place)}</span></a
								>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section>
			<h2>Games{#if profile.finished}&nbsp;<span class="count">{profile.finished}</span>{/if}</h2>
			{#if games.length}
				<ol class="games">
					{#each games as game (game.id)}
						{@const won = game.result?.winner === game.side}
						<li>
							<Stone side={game.side} />
							<span class="vs">
								vs <strong><Name player={game.opponent} link /></strong>
								{#if game.opponentRating}<span class="quiet">{rating(game.opponentRating)}</span>{/if}
							</span>
							<span class="meta">
								<span class="size">Size {game.size}</span>
								<span class="day">{date(game.started)}</span>
							</span>
							<span class="result" class:won>{game.result && outcome(game.result, game.side)}</span>
							<a class="open" href="/game/{game.id}"><span class="word">Open</span></a>
						</li>
					{/each}
				</ol>
				{#if more}<button onclick={showMore} disabled={fetching}>Show more</button>{/if}
			{:else}
				<p class="quiet">No finished games yet.</p>
			{/if}
		</section>

		{#if profile.reviews.length}
			<section>
				<h2>Reviews</h2>
				<ol class="reviews">
					{#each profile.reviews as review (review.review)}
						<li>
							<a href="/review/{review.review}">{review.title}</a>
							{#if !review.public}<span class="tag">{review.unlisted ? 'Unlisted' : 'Private'}</span>{/if}
							<span class="quiet">{#if review.size}Size {review.size} · {/if}{date(review.changed)}</span>
						</li>
					{/each}
				</ol>
			</section>
		{/if}
	</div>
{/if}

<style>
	/* The ratings come before the games being played, except on a phone. */
	.profile {
		display: flex;
		flex-direction: column;
	}

	.ratings-area {
		order: -1;
	}

	/* Asking you to confirm your email: above everything, in the alert colour, every visit. */
	.unconfirmed {
		order: -3;
		padding: var(--space-4);
		border: 2px solid var(--alert);
		border-left-width: 0.5rem;
		border-radius: var(--round);
		background: color-mix(in oklab, var(--alert) 12%, var(--page));
	}

	.unconfirmed h2 {
		margin: 0 0 var(--space-2);
		color: var(--alert);
	}

	.unconfirmed .again {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-top: var(--space-3);
	}

	.unconfirmed strong {
		overflow-wrap: anywhere;
	}

	/* Their cells, then their name and the line under it; on a phone, the cells above, so the name
	   has the width. */
	header {
		--cells: 4.5rem;
		order: -2;
		display: flex;
		align-items: center;
		gap: var(--space-3) var(--space-4);
		margin-bottom: var(--space-5);
	}

	h1 {
		margin-bottom: var(--space-1);
	}

	p {
		margin: 0;
	}

	.quiet {
		color: var(--ink-quiet);
	}

	section {
		margin-bottom: var(--space-5);
	}

	ul,
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	strong :global(a) {
		text-decoration: none;
	}

	strong :global(a:hover) {
		text-decoration: underline;
	}

	/* ---- Playing now: a game a row, its board, who against, and Watch ---- */

	.playing {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.playing li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3) var(--space-2) var(--space-2);
		border-radius: 1rem;
		background: var(--panel);
	}

	.no-board {
		width: 72px;
		height: 72px;
		border-radius: 0.375rem;
		background: var(--page);
	}

	.about {
		flex: 1;
		min-width: 0;
	}

	/* Who against, on one line: a long name is cut short, never the stone or rating. */
	.who {
		display: flex;
		align-items: center;
		gap: 0.35em;
		white-space: nowrap;
	}

	.who strong {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.about .quiet {
		font-size: 0.875rem;
	}

	/* Watch, set off from the panel it's on. */
	.playing .button {
		background: var(--page);
	}

	/* ---- Ratings: a card per size ---- */

	.ratings {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: var(--space-2);
	}

	.ratings li {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-4) var(--space-4);
		border-radius: 1rem;
		background: var(--panel);
	}

	.ratings .size,
	.ratings .place {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	.ratings .size {
		font-weight: 600;
	}

	.place:hover {
		color: var(--ink);
	}

	.number {
		font: 700 2.5rem/1.1 var(--display);
		letter-spacing: -0.03em;
	}

	.number.provisional {
		color: var(--ink-quiet);
	}

	.narrow {
		display: none;
	}

	/* ---- Games: a row each ---- */

	/* In the text's face, so the number reads as a count beside the heading, not part of it. */
	.count {
		font-family: var(--text);
		font-weight: 500;
		color: var(--ink-quiet);
	}

	.games {
		border-top: 1px solid var(--line);
	}

	.games li {
		position: relative;
		display: grid;
		grid-template-areas: 'day stone vs size result open';
		/* The room to spare goes to the result, so the row reads together and Open sits at the end. */
		grid-template-columns: 5rem 1.5rem minmax(0, 18rem) 5rem minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-2);
		padding-block: 0.75rem;
		border-bottom: 1px solid var(--line);
	}

	.games li > :global(.stone) {
		grid-area: stone;
	}

	.vs {
		grid-area: vs;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The size and the day: two columns on a wide screen, one line under the opponent on a phone. */
	.meta {
		display: contents;
	}

	.games .size {
		grid-area: size;
		color: var(--ink-quiet);
	}

	.day {
		grid-area: day;
		color: var(--ink-quiet);
	}

	.result {
		grid-area: result;
		color: var(--ink-quiet);
	}

	.result.won {
		color: var(--ink);
		font-weight: 600;
	}

	/* The whole row opens the game. */
	.open {
		grid-area: open;
	}

	.open::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.games li:hover .open {
		text-decoration-thickness: 2px;
	}

	/* The opponent's name stays its own link above the row's. */
	.vs :global(a) {
		position: relative;
		z-index: 1;
	}

	button {
		margin-top: var(--space-3);
	}

	/* ---- Reviews: a line each ---- */

	.reviews {
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--line);
		list-style: none;
	}

	.reviews li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-1) var(--space-3);
		padding-block: 0.75rem;
		border-bottom: 1px solid var(--line);
	}

	.reviews a {
		min-width: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.reviews .quiet {
		margin-left: auto;
		font-size: 0.875rem;
	}

	.tag {
		padding: 0 0.5rem;
		border: 1px solid var(--line);
		border-radius: var(--round);
		color: var(--ink-quiet);
		font-size: 0.75rem;
		font-weight: 600;
	}

	@media (max-width: 40rem) {
		header {
			--cells: 3.5rem;
			flex-direction: column;
			align-items: start;
		}

		.ratings-area {
			order: 0;
		}

		.ratings {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.ratings li {
			padding: var(--space-3);
		}

		.number {
			font-size: 1.75rem;
		}

		.wide {
			display: none;
		}

		.narrow {
			display: inline;
		}

		/* Two lines a game, the whole row the link to it, with a › at the edge. */
		.games li {
			grid-template-areas:
				'stone vs result open'
				'. meta meta open';
			grid-template-columns: 1.25rem minmax(0, 1fr) auto 1rem;
			row-gap: var(--space-1);
		}

		.meta {
			display: block;
			grid-area: meta;
			color: var(--ink-quiet);
			font-size: 0.875rem;
		}

		.day::before {
			content: ' · ';
		}

		.open {
			color: var(--ink-quiet);
			text-decoration: none;
		}

		.open::before {
			content: '›';
			font-size: 1.25rem;
		}

		.word {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
</style>

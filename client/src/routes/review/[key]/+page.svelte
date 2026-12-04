<script lang="ts">
	// A review: a finished game gone over together, or alone, and kept (see server/src/reviews.rs).
	// What the page and the server say to each other, who's here and who leads, and the shared board
	// are ReviewRoom's (#lib/review/reviewRoom.svelte.ts); AnalysisView draws the board, and this page
	// adds the review's bar, whom the board follows, who's here, and the chat. The game's two players
	// follow their game too, for a rematch from the bar. Another review in the address, as one started
	// from this one's board, gets a ReviewRoom of its own.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AnalysisView from '#lib/analysis/AnalysisView.svelte';
	import { download } from '#lib/analysis/download.ts';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import type { Rules } from '#lib/board/rules.ts';
	import { LiveGame } from '#lib/live/liveGame.svelte.ts';
	import { ensurePlayer } from '#lib/live/me.svelte.ts';
	import Here from '#lib/review/Here.svelte';
	import ReviewBar from '#lib/review/ReviewBar.svelte';
	import ReviewChat from '#lib/review/ReviewChat.svelte';
	import ReviewStatus from '#lib/review/ReviewStatus.svelte';
	import { ReviewRoom } from '#lib/review/reviewRoom.svelte.ts';

	const key = $derived(page.params.key ?? '');
	let rules = $state.raw<Rules | null>(null);
	let room = $state.raw<ReviewRoom | null>(null);
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	/** Why there's no review to show, when it's not the review's own doing: rules that didn't load. */
	let failed = $state('');

	const stopped = $derived(failed ? { text: failed, reload: true } : (room?.stopped ?? null));
	const board = $derived(room?.board ?? null);
	const leader = $derived(
		room?.leaderAt && room.here.leader && !room.leading && !room.deleted ? { node: room.leaderAt, name: room.here.leader } : null
	);
	/** Whether this page's player played the game, so may ask for a rematch from here. */
	const played = $derived(!!room?.you && !!room.record && [room.record.black.name, room.record.white.name].includes(room.you.name));

	// A ReviewRoom for each review the address names, closed when it names another or the page goes.
	$effect(() => {
		const review = key;
		let live: ReviewRoom | null = null;
		let left = false;
		loadRules().then(
			(loaded) => {
				if (left) return;
				rules = loaded;
				aiming ??= new Aiming(loaded);
				live = new ReviewRoom(review, loaded, { opened: (opened) => goto(`/review/${opened}`) });
				room = live;
				live.connect();
			},
			(e) => (failed = `Couldn't load the rules: ${e instanceof Error ? e.message : e}.`)
		);
		return () => {
			left = true;
			live?.close();
			room = null;
		};
	});

	// The game, followed for a rematch, by its players alone.
	let rematch = $state.raw<LiveGame | null>(null);
	$effect(() => {
		if (!played || !rules || !room) return;
		const game = new LiveGame(room.game, rules, { rematchStarted: (started) => goto(`/game/${started}`) });
		game.connect();
		rematch = game;
		return () => {
			game.close();
			rematch = null;
		};
	});

	/** Makes this browser a guest, so it has a name to talk under, and joins the review again as them. */
	async function joinChat(): Promise<void> {
		try {
			await ensurePlayer();
			room?.reconnect();
		} catch (e) {
			if (room) room.notice = { text: `Couldn't join the chat: ${e instanceof Error ? e.message : e}.` };
		}
	}
</script>

<svelte:head>
	<title>{room?.title ? `${room.title} · ` : ''}Review · Vo</title>
</svelte:head>

{#if stopped}
	<p>
		{stopped.text}
		{#if stopped.reload}<button onclick={() => location.reload()}>Reload</button>{/if}
	</p>
{:else if !room || !board || !aiming || !room.record}
	<p>Loading the review…</p>
{:else}
	{@const live = room}
	{@const record = room.record}
	<AnalysisView {board} {aiming} {leader} notice={live.notice}>
		{#snippet bar()}<ReviewBar room={live} {record} {rematch} ondownload={() => download(board)} />{/snippet}
		{#snippet status()}<ReviewStatus room={live} />{/snippet}
		{#snippet after()}
			{#if live.public && !live.deleted}
				<Here room={live} />
				<ReviewChat room={live} onjoin={joinChat} />
			{/if}
		{/snippet}
	</AnalysisView>
{/if}

<style>
	p {
		margin: 0;
	}
</style>

<script lang="ts">
	// A game's news, as one page sees it, just above its moves at the table (#lib/Table.svelte): how
	// it goes on, and anything that waits on this page's player, such as a pass that would end it, an
	// undo or a rematch they're asked for, or a win they may claim. How it ended is the seats' to say;
	// the news says only why, when the seats' word for it needs that. Once it's over, a review of it
	// going on is news too, with the way to join it.
	import Decision from '#lib/Decision.svelte';
	import { SIDE_NAME } from '#lib/words.ts';
	import type { LiveGame } from './liveGame.svelte';
	import type { Side } from './wire';

	const SIDES: readonly Side[] = ['B', 'W'];
	/** How long a player must be away before the page says they've left: a reload is no leaving. */
	const LEFT_AFTER_MS = 5000;

	interface Props {
		game: LiveGame;
		/** The page's clock, for how long a player has been away. */
		now: number;
		/** Whether passing now would end the game, as the page has already asked the rules. */
		passEnds: boolean;
	}

	let { game, now, passEnds }: Props = $props();

	/** A player's name, with "(you)" for this page's own. */
	function who(side: Side): string {
		const players = game.players;
		if (!players) return SIDE_NAME[side];
		const name = players[side].name;
		return players.you === side ? `${name} (you)` : name;
	}
</script>

{#if game.players && game.position}
	{@const { players, result, rematch, started } = game}
	{@const { toMove, passes } = game.position}
	{@const other = toMove === 'B' ? 'W' : 'B'}
	{#if result}
		{@const opponent = players.you && players[players.you === 'B' ? 'W' : 'B'].name}
		<!-- A game is called off on the side whose turn it was, for making no first move. -->
		{#if result.endedBy === 'aborted'}
			<p class="quiet">{who(toMove)} didn't make a first move in time.</p>
		{:else if result.endedBy === 'interrupted'}
			<p class="quiet">Interrupted by a restart.</p>
		{/if}
		{#if rematch?.state === 'started'}
			<p>
				{players.you ? 'You played again.' : "They're playing again."}
				<a href="/game/{rematch.game}">{players.you ? 'The rematch' : 'Watch'}</a>
			</p>
		{:else if rematch?.state === 'asked' && players.you && rematch.by !== players.you}
			<Decision>
				<p>{opponent} asks for a rematch.</p>
				<div class="actions">
					<button class="primary" onclick={() => game.askRematch()}>Accept</button>
					<button onclick={() => game.noRematch()}>Decline</button>
				</div>
			</Decision>
		{:else if rematch?.state === 'asked' && players.you}
			<p class="asked">
				<span class="quiet">You asked {opponent} for a rematch.</span>
				<button class="plain" onclick={() => game.noRematch()}>Cancel</button>
			</p>
		{/if}
		{#if game.reviewing}
			<p>Being reviewed now · {game.reviewing.here} here. <a href="/review/{game.reviewing.review}">Join</a></p>
		{/if}
	{:else}
		{#if game.marking}
			{@const left = Math.ceil(game.markingLeft(now) / 1000)}
			{@const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
			{#if players.you}
				{@const accepts = game.opponentAccepted ? "They've accepted · " : game.accepted ? 'Waiting for them · ' : ''}
				<Decision>
					<p>Both passed.</p>
					<p class="quiet">{accepts}{clock} left</p>
				</Decision>
			{:else}
				<p class="quiet">Both passed: marking dead stones · {clock} left.</p>
			{/if}
		{:else if passEnds}
			<Decision><p>{who(other)} passed.</p></Decision>
		{:else if !players.you}
			<p class="quiet">{who(toMove)} to play{#if passes > 0}, after {who(other)} passed{/if}.</p>
		{:else if players.you !== toMove}
			<p class="quiet">Waiting for {who(toMove)}{#if passes > 0}, after you passed{/if}.</p>
		{/if}
		{#if game.markedAlready && players.you}
			<p class="quiet">If you both pass again, the game ends with every stone counted as alive.</p>
		{/if}
		<!-- An undo is asked of the side to move, by the side that just moved. -->
		{#if game.undo === 'asked' && players.you === toMove}
			<Decision>
				<p>{who(other)} asks to undo their last move.</p>
				<div class="actions">
					<button class="primary" onclick={() => game.allowUndo()}>Allow</button>
					<button onclick={() => game.declineUndo()}>Decline</button>
				</div>
			</Decision>
		{:else if game.undo === 'asked'}
			<p class="quiet">{players.you ? `Waiting for ${who(toMove)} to answer your undo request.` : `${who(other)} asks to undo their last move.`}</p>
		{:else if game.undo === 'declined' && players.you === other}
			<p class="quiet">{who(toMove)} declined to let you undo your last move.</p>
		{/if}
		{#if !started}
			{#if players.you}
				<p class="quiet">
					{#if players.you === toMove}Make your first move within 20 seconds, or the game is called
						off.{:else}{who(toMove)} has 20 seconds to make a first move.{/if}
				</p>
			{/if}
		{:else}
			<!-- Only once the game has started: before then, the first-move deadline speaks for anyone absent. -->
			{#each SIDES as side (side)}
				{@const away = game.awayFor(side, now)}
				{#if away !== null && away >= LEFT_AFTER_MS}
					<p>{who(side)} has left the game.</p>
				{/if}
			{/each}
		{/if}
		{#if game.presence?.told.claimable && game.presence.told.claimable === players.you}
			<Decision>
				<p>They've been gone 30 seconds.</p>
				<div class="actions">
					<button class="primary" onclick={() => game.claimWin()}>Claim the win</button>
				</div>
			</Decision>
		{/if}
	{/if}
	{#if !game.connected}<p class="quiet">Reconnecting…</p>{/if}
{/if}

<style>
	.quiet {
		color: var(--ink-quiet);
	}

	/* Taking it back, at the end of the line that says it was asked. */
	.asked {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
</style>

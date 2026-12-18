<script lang="ts">
	// The analysis board: a position worth going over, and every move tried from it, kept as a tree,
	// on this page alone. It opens on an empty board (/analysis?size=13), or on a finished game, the
	// game's moves as the main line (/analysis?game=<id>), which nothing links to any more: a finished
	// game is gone over in a review (/review/<key>). The tree can be downloaded as an SGF file, and a
	// file opened in its place, by the button or by dropping it on the page. What the analysis is and
	// does is AnalysisBoard's (#lib/analysis/analysisBoard.svelte.ts), and AnalysisView draws it; this
	// page opens it, with what's being gone over in a bar above (AnalysisBar), and does what needs the
	// browser: the address, files, and asking first. Save as review keeps the whole tree as a private
	// review of the player's own, and goes there, to go on with it, and share it once it's public.
	import { goto, replaceState } from '$app/navigation';
	import { onMount } from 'svelte';
	import GameSettings from '#lib/GameSettings.svelte';
	import AnalysisBar from '#lib/analysis/AnalysisBar.svelte';
	import AnalysisView from '#lib/analysis/AnalysisView.svelte';
	import { AnalysisBoard } from '#lib/analysis/analysisBoard.svelte.ts';
	import { download } from '#lib/analysis/download.ts';
	import { SgfError } from '#lib/analysis/sgf.ts';
	import { Aiming } from '#lib/board/aiming.svelte.ts';
	import { loadRules } from '#lib/board/load.ts';
	import { komiForSize, radiusForSize, sizeAsked, STANDARD_SIZE } from '#lib/board/sizes.ts';
	import type { Rules } from '#lib/board/rules.ts';
	import { call } from '#lib/live/api.ts';
	import type { GameRecord } from '#lib/live/wire.ts';
	import { saveAsReview } from '#lib/review/saveAsReview.ts';

	let rules: Rules;
	/** Made once the rules are loaded. */
	let aiming = $state.raw<Aiming | null>(null);
	let board = $state.raw<AnalysisBoard | null>(null);
	/** The size of an empty board, the standard one unless changed, which it can be until a move is played on it. */
	let size = $state(STANDARD_SIZE);
	let failed = $state('');
	/** What came of opening a file, when it wasn't all opened. */
	let opening = $state('');
	let filePicker = $state<HTMLInputElement>();

	onMount(() => {
		open();
	});

	/** Loads the rules, then the game or the empty board the address asks for. */
	async function open(): Promise<void> {
		try {
			rules = await loadRules();
		} catch (e) {
			failed = `Couldn't load the rules: ${e instanceof Error ? e.message : e}.`;
			return;
		}
		aiming = new Aiming(rules);
		const asked = new URLSearchParams(location.search);
		const id = asked.get('game');
		if (id === null) {
			size = sizeAsked(asked);
			board = AnalysisBoard.empty(rules, radiusForSize(size), komiForSize(size));
			return;
		}
		try {
			// A game's id is a number; anything else is a mistyped link.
			if (!/^\d+$/.test(id)) throw new Error("There's no such game.");
			const record = await call<GameRecord>('GET', `/games/${id}`);
			board = AnalysisBoard.ofGame(rules, id, record);
		} catch (e) {
			failed = e instanceof Error ? e.message : String(e);
		}
	}

	/** An empty board of another size, while nothing has been played on this one. */
	function resize(): void {
		const comment = board?.tree.root.comment;
		const resized = AnalysisBoard.empty(rules, radiusForSize(size), komiForSize(size));
		if (comment) resized.comment(comment);
		board = resized;
		opening = '';
		// Only the address changes, not the page, so the size dial stays open as the size is tried.
		replaceState(`?size=${size}`, {});
	}

	/** Opens an SGF file in place of the board, after asking, if that would lose moves or comments. */
	async function openFile(chosen: File): Promise<void> {
		if (board?.changed && !confirm(`Open ${chosen.name} in place of the moves and comments here?`)) return;
		try {
			const opened = AnalysisBoard.ofFile(rules, chosen.name, await chosen.text());
			board = opened.board;
			opening = opened.problems.length ? `Not all of ${chosen.name} opened. ${opened.problems.join(' ')}` : '';
		} catch (e) {
			if (!(e instanceof SgfError)) throw e;
			opening = `Couldn't open ${chosen.name}: ${e.message}.`;
			return;
		}
		// The address no longer says what's on the board: a game, or a size.
		goto('/analysis', { replace: true, shallow: true });
	}

	let saving = $state(false);

	/** Keeps the whole tree as a review, named for who played if it says, or for its file, and goes to it. */
	async function saveReview(): Promise<void> {
		const shown = board;
		if (!shown || saving) return;
		saving = true;
		try {
			const origin = shown.origin;
			const otherwise = (origin.kind === 'file' && origin.name.replace(/\.sgf$/i, '').trim()) || 'Analysis';
			// A title is at most 80 characters, counted as the server counts them: whole ones, not halves of an emoji.
			const title = Array.from(shown.reviewTitle(otherwise).trim()).slice(0, 80).join('') || 'Analysis';
			const review = await saveAsReview(() => shown.toReview(title));
			await goto(`/review/${review}`);
		} catch (e) {
			opening = `Couldn't save it as a review: ${e instanceof Error ? e.message : e}`;
		} finally {
			saving = false;
		}
	}

	function onpick(event: Event & { currentTarget: HTMLInputElement }): void {
		const chosen = event.currentTarget.files?.[0];
		// Cleared, so picking the same file again opens it again.
		event.currentTarget.value = '';
		if (chosen) openFile(chosen);
	}

	/** Lets a file be dropped on the page, rather than the browser leaving the page for it. */
	function ondragover(event: DragEvent): void {
		if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
	}

	/** Opens a file dropped on the page. Anything else dropped, such as words into the comment, goes where it would. */
	function ondrop(event: DragEvent): void {
		const chosen = event.dataTransfer?.files[0];
		if (!chosen) return;
		event.preventDefault();
		if (board) openFile(chosen);
	}
</script>

<svelte:head>
	<title>{board?.origin.kind === 'game' ? 'Review' : 'Analysis'} · Vo</title>
</svelte:head>

<svelte:window {ondragover} {ondrop} />

<!-- Save as review, Download and Open: in the bar above on a wide screen, and last on a phone. -->
{#snippet files()}
	<button class="link" disabled={saving} onclick={saveReview}>Save as review</button>
	<button class="link" onclick={() => board && download(board)}>Download SGF</button>
	<button class="link" onclick={() => filePicker?.click()}>Open SGF…</button>
{/snippet}

<input bind:this={filePicker} type="file" accept=".sgf" hidden onchange={onpick} />

{#if failed}
	<p role="alert">{failed}</p>
{:else if !board || !aiming}
	<p>Loading…</p>
{:else}
	{@const origin = board.origin}
	<h1 class="visually-hidden">{origin.kind === 'game' ? 'Review' : 'Analysis'}</h1>
	<AnalysisView {board} {aiming}>
		{#snippet bar()}<AnalysisBar {origin} {size} {files} />{/snippet}
		{#snippet status()}
			{#if origin.kind === 'empty' && board?.untouched}
				<div class="size"><GameSettings bind:size clock={false} onchange={resize} /><span class="quiet" aria-hidden="true">Board size</span></div>
			{/if}
		{/snippet}
		{#snippet after()}
			{#if opening}<p role="status">{opening}</p>{/if}
			<p class="files">{@render files()}</p>
		{/snippet}
	</AnalysisView>
{/if}

<style>
	p {
		margin: 0;
	}

	/* The dial for an empty board's size, and its name. */
	.size {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-left: calc(-1 * var(--space-2));
	}

	.quiet {
		color: var(--ink-quiet);
		font-size: 0.875rem;
	}

	.files {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-3);
		font-size: 0.875rem;
	}

	/* On a wide screen, Download and Open are in the bar above. */
	@media (min-width: 50rem) {
		.files {
			display: none;
		}
	}
</style>

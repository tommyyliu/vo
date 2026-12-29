<script lang="ts">
	import { page } from '$app/state';
	import { title } from '../analysis/words';
	import type { ReviewRoom } from './reviewRoom.svelte';

	let { room }: { room: ReviewRoom } = $props();
	let dialog: HTMLDialogElement;
	let field = $state<HTMLInputElement>();
	let position = $state('');
	let label = $state('');
	let includePosition = $state(false);
	let copied = $state('');
	let failed = $state(false);
	let previousNotice = $state.raw<ReviewRoom['notice']>(null);
	const address = $derived(page.url.origin + page.url.pathname + (includePosition ? '?' + position : ''));

	function open() {
		// Freeze the selected position even if the leader moves while the dialog is open.
		const current = room.board!.current;
		position = room.positionQuery();
		label = title(current);
		includePosition = false;
		copied = '';
		failed = false;
		previousNotice = room.notice;
		dialog.showModal();
	}

	async function copy() {
		const link = address;
		try {
			await navigator.clipboard.writeText(link);
			copied = link;
			failed = false;
		} catch {
			field?.select();
			failed = true;
		}
	}
</script>

<button class="share" onclick={open} aria-haspopup="dialog">Share</button>
<dialog bind:this={dialog} aria-labelledby="share-title">
	<header>
		<h2 id="share-title">Share review</h2>
		<button class="plain" onclick={() => dialog.close()}>Done</button>
	</header>
	{#if room.public || room.unlisted}
		{#if room.public}
			<p>Public · Anyone can find this review on Watch or the host’s profile.</p>
		{:else}
			<p>Unlisted · Anyone with the link can open this review. It’s hidden from public listings.</p>
		{/if}
		<label><input type="checkbox" bind:checked={includePosition} /> Open in Explore at this position ({label})</label>
		<div class="link">
			<input bind:this={field} readonly aria-label="Review link" value={address} onfocus={(event) => event.currentTarget.select()} />
			{#if navigator.clipboard}
				<button class="primary" onclick={copy}>{copied === address ? 'Copied' : 'Copy link'}</button>
			{/if}
		</div>
		{#if failed}<p role="alert">Copy the selected link manually.</p>{/if}
		{#if room.hosting}
			{#if room.public}
				<p>Unlisting removes this review from public listings. Existing links still work.</p>
				<button disabled={!room.connected} onclick={() => room.makeUnlisted()}>Make unlisted</button>
			{:else}
				<button disabled={!room.connected} onclick={() => room.makePublic()}>Make public</button>
			{/if}
		{/if}
	{:else}
		<p>This review is private. Make it unlisted to let anyone with the link open it without listing it on Watch or your public profile.</p>
		<p>Once shared, it can’t be made private again.</p>
		<button class="primary" disabled={!room.connected} onclick={() => room.makeUnlisted()}>Make unlisted</button>
	{/if}
	{#if !room.connected}
		<p role="status">Reconnecting…</p>
	{:else if room.notice && room.notice !== previousNotice}
		<p role="alert">{room.notice.text}</p>
	{/if}
</dialog>

<style>
	.share {
		min-height: 2.25rem;
		padding-inline: 1rem;
		font-size: 0.875rem;
	}

	dialog {
		width: min(27rem, 92vw);
		padding: var(--space-4);
		border: 1px solid var(--line);
		border-radius: 1.25rem;
		background: var(--page);
		color: var(--ink);
	}

	dialog[open] {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
	}

	dialog::backdrop {
		background: rgb(0 0 0 / 35%);
	}

	header,
	label,
	.link {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	header {
		justify-content: space-between;
	}

	h2,
	p {
		margin: 0;
	}

	p {
		color: var(--ink-quiet);
	}

	.link input {
		min-width: 0;
		flex: 1;
	}
</style>

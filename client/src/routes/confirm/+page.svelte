<script lang="ts">
	// Where the link in a confirmation email leads (server/src/confirming.rs). Opening it confirms:
	// the page sends the link's token, so a mail app that only fetches the link confirms nothing.
	// Then it says whose address is confirmed, with the way to their profile, or that the link is
	// used up or expired, with the way to ask for another.
	import { onMount } from 'svelte';
	import { call } from '#lib/live/api.ts';
	import { signedIn } from '#lib/live/me.svelte.ts';
	import type { PlayerName } from '#lib/live/wire.ts';

	let confirmed = $state<PlayerName | null>(null);
	let failed = $state('');

	// The page is prerendered, so the token is read from the address once it's open.
	onMount(() => {
		const token = new URL(location.href).searchParams.get('token') ?? '';
		// Out of the address, so it isn't kept in the history or shown on screen.
		history.replaceState(history.state, '', location.pathname);
		call<PlayerName>('POST', '/confirm', { token }).then(
			async (player) => {
				confirmed = player;
				// This browser's tabs ask again who they are, so a profile open in one of them stops
				// asking to confirm. Asked whoever they are: this tab may not know yet, and a tab signed
				// in as someone else just hears the same answer.
				await signedIn();
			},
			(e) => (failed = e instanceof Error ? e.message : String(e))
		);
	});
</script>

<svelte:head>
	<title>Confirm your email · Vo</title>
</svelte:head>

<div class="narrow card">
	<h1>Confirm your email</h1>
	{#if confirmed}
		<p>Your email address is confirmed. Thank you!</p>
		<p><a class="button primary" href="/player/{encodeURIComponent(confirmed.name)}">Go to your profile</a></p>
	{:else if failed}
		<p role="alert">{failed}</p>
		<p>
			Your profile can send you a new link: <a href="/login">log in</a>, then open your profile from the
			menu at the top.
		</p>
	{:else}
		<p>Confirming…</p>
	{/if}
</div>

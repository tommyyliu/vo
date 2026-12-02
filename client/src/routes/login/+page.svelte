<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { call } from '#lib/live/api.ts';
	import { signedIn } from '#lib/live/me.svelte.ts';
	import { afterSigningIn, signInLink } from '#lib/live/signingIn.ts';

	// The page is prerendered, so where to come back to is read from the address once it's open.
	let otherWay = $state('/signup');
	onMount(() => (otherWay = signInLink('/signup', new URL(location.href))));

	let email = $state('');
	let password = $state('');
	let error = $state('');

	async function logIn(event: SubmitEvent) {
		event.preventDefault();
		try {
			await call('POST', '/login', { email, password });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			return;
		}
		// This tab, and this browser's others, now play as this account.
		await signedIn();
		// Back to the page signing in was asked from.
		goto(afterSigningIn(new URL(location.href)));
	}
</script>

<svelte:head>
	<title>Log in · Vo</title>
</svelte:head>

<div class="narrow">
	<h1>Log in</h1>

	<form class="stack" onsubmit={logIn}>
		<div class="field">
			<label>Email <input type="email" bind:value={email} required autocomplete="username" /></label>
		</div>
		<div class="field">
			<label>
				Password
				<input type="password" bind:value={password} required autocomplete="current-password" />
			</label>
		</div>
		<div class="actions"><button class="primary">Log in</button></div>
		{#if error}<p role="alert">{error}</p>{/if}
	</form>

	<p>New here? <a href={otherWay}>Sign up</a></p>
</div>

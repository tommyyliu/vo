<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Field from '#lib/Field.svelte';
	import { emailProblem, filledIn } from '#lib/live/accountRules.ts';
	import { call } from '#lib/live/api.ts';
	import { signedIn } from '#lib/live/me.svelte.ts';
	import { afterSigningIn, signInLink } from '#lib/live/signingIn.ts';

	// The page is prerendered, so where to come back to is read from the address once it's open.
	let otherWay = $state('/signup');
	onMount(() => (otherWay = signInLink('/signup', new URL(location.href))));

	let email = $state('');
	let password = $state('');
	let error = $state('');
	/** Whether the form has been sent: every field's problem is said from then on. */
	let sent = $state(false);
	const passwordProblem = filledIn('password');

	async function logIn(event: SubmitEvent) {
		event.preventDefault();
		sent = true;
		error = '';
		if (emailProblem(email, 'sent') || passwordProblem(password, 'sent')) return;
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

<div class="narrow card">
	<h1>Log in</h1>

	<!-- The fields say what's wrong themselves, so the browser's own checks are off. -->
	<form class="stack" onsubmit={logIn} oninput={() => (error = '')} novalidate>
		<Field label="Email" type="email" bind:value={email} problem={emailProblem} {sent} autocomplete="username" />
		<Field label="Password" type="password" bind:value={password} problem={passwordProblem} {sent} autocomplete="current-password" />
		<div class="actions"><button class="primary">Log in</button></div>
		{#if error}<p role="alert">{error}</p>{/if}
	</form>

	<p><a href="/reset">Forgot your password?</a></p>
	<p>New here? <a href={otherWay}>Sign up</a></p>
</div>

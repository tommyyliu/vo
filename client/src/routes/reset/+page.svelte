<script lang="ts">
	// Setting a forgotten password again (server/src/resetting.rs). Opened from the log-in page, it
	// asks for the account's email and has a link sent there. Opened from that link, it asks for the
	// new password and sends it with the link's token, so a mail app that only fetches the link uses
	// up nothing. Then this browser is logged in, and every other one logged out.
	import { onMount } from 'svelte';
	import Field from '#lib/Field.svelte';
	import { emailProblem, passwordProblem } from '#lib/live/accountRules.ts';
	import { ApiRefusal, call } from '#lib/live/api.ts';
	import { signedIn } from '#lib/live/me.svelte.ts';
	import type { PlayerName } from '#lib/live/wire.ts';

	/** The link's token, once the page is open: empty when it was opened without one. */
	let token = $state<string | null>(null);

	// The page is prerendered, so the token is read from the address once it's open.
	onMount(() => {
		token = new URL(location.href).searchParams.get('token') ?? '';
		// Out of the address, so it isn't kept in the history or shown on screen.
		if (token) history.replaceState(history.state, '', location.pathname);
	});

	let email = $state('');
	let password = $state('');
	let error = $state('');
	/** Whether the form has been sent: every field's problem is said from then on. */
	let sent = $state(false);
	/** Whether a link was asked for. */
	let asked = $state(false);
	/** Whether the link the page was opened from is used up, so another must be asked for. */
	let badLink = $state(false);
	/** Whose password was set. */
	let done = $state<PlayerName | null>(null);

	async function ask(event: SubmitEvent) {
		event.preventDefault();
		sent = true;
		error = '';
		if (emailProblem(email, 'sent')) return;
		try {
			await call('POST', '/reset/ask', { email });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			return;
		}
		asked = true;
	}

	async function reset(event: SubmitEvent) {
		event.preventDefault();
		sent = true;
		error = '';
		if (passwordProblem(password, 'sent')) return;
		try {
			done = await call<PlayerName>('POST', '/reset', { token, password });
		} catch (e) {
			if (e instanceof ApiRefusal && e.kind === 'badLink') {
				badLink = true;
				sent = false;
				return;
			}
			error = e instanceof Error ? e.message : String(e);
			return;
		}
		// This tab, and this browser's others, now play as this account.
		await signedIn();
	}
</script>

<svelte:head>
	<title>Forgot your password · Vo</title>
</svelte:head>

<div class="narrow card">
	{#if done}
		<h1>Your new password</h1>
		<p>Your password is changed, and you're logged in. Anywhere else, log in again with the new one.</p>
		<p><a class="button primary" href="/">Play</a></p>
	{:else if token && !badLink}
		<h1>Choose a new password</h1>
		<form class="stack" onsubmit={reset} oninput={() => (error = '')} novalidate>
			<Field label="New password" type="password" bind:value={password} problem={passwordProblem} {sent} autocomplete="new-password" />
			<div class="actions"><button class="primary">Set password</button></div>
			{#if error}<p role="alert">{error}</p>{/if}
		</form>
	{:else if token !== null}
		<h1>Forgot your password?</h1>
		{#if asked}
			<p role="status">
				If <strong>{email.trim()}</strong> has an account, a link to choose a new password is on its way. It
				works for an hour. Check your spam folder if it doesn't arrive.
			</p>
			<p><a href="/login">Back to log in</a></p>
		{:else}
			{#if badLink}
				<p role="alert">That link has been used or has expired. Ask for another below.</p>
			{:else}
				<p>Enter your account's email, and we'll send you a link to choose a new password.</p>
			{/if}
			<form class="stack" onsubmit={ask} oninput={() => (error = '')} novalidate>
				<Field label="Email" type="email" bind:value={email} problem={emailProblem} {sent} autocomplete="username" />
				<div class="actions"><button class="primary">Send a link</button></div>
				{#if error}<p role="alert">{error}</p>{/if}
			</form>
			<p><a href="/login">Back to log in</a></p>
		{/if}
	{/if}
</div>

<script lang="ts">
	// Making an account: a username, an email and a password, each rule said at its field when
	// it's broken (lib/live/accountRules.ts). What only the server can know is said at the field too:
	// a username or email that's taken, until it's changed. Any other refusal goes under the form,
	// until something's typed again.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Field from '#lib/Field.svelte';
	import { emailProblem, nameProblem, passwordProblem, type Problem } from '#lib/live/accountRules.ts';
	import { ApiRefusal, call } from '#lib/live/api.ts';
	import { signedIn } from '#lib/live/me.svelte.ts';
	import { afterSigningIn, signInLink } from '#lib/live/signingIn.ts';

	// The page is prerendered, so where to come back to is read from the address once it's open.
	let otherWay = $state('/login');
	onMount(() => (otherWay = signInLink('/login', new URL(location.href))));

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let error = $state('');
	/** Whether the form has been sent: every field's problem is said from then on. */
	let sent = $state(false);
	/** The username and the email the server said were taken. */
	let takenName = $state<string | null>(null);
	let takenEmail = $state<string | null>(null);

	/** A field's own problem, or that what's typed in it is taken. */
	const orTaken =
		(problem: Problem, taken: () => string | null, said: string): Problem =>
		(value, stage) =>
			problem(value, stage) ?? (value === taken() ? said : null);
	const nameField = orTaken(nameProblem, () => takenName, 'That username is taken');
	const emailField = orTaken(emailProblem, () => takenEmail, 'That email already has an account');

	async function signUp(event: SubmitEvent) {
		event.preventDefault();
		sent = true;
		error = '';
		if ([nameField(name, 'sent'), emailField(email, 'sent'), passwordProblem(password, 'sent')].some(Boolean)) return;
		try {
			await call('POST', '/signup', { name, email, password });
		} catch (e) {
			if (e instanceof ApiRefusal && e.kind === 'nameTaken') takenName = name;
			else if (e instanceof ApiRefusal && e.kind === 'emailTaken') takenEmail = email;
			else error = e instanceof Error ? e.message : String(e);
			return;
		}
		// This tab, and this browser's others, now play as this account.
		await signedIn();
		// Back to the page signing in was asked from.
		goto(afterSigningIn(new URL(location.href)));
	}
</script>

<svelte:head>
	<title>Sign up · Vo</title>
</svelte:head>

<div class="narrow card">
	<h1>Sign up</h1>

	<!-- The fields say what's wrong themselves, so the browser's own checks are off. -->
	<form class="stack" onsubmit={signUp} oninput={() => (error = '')} novalidate>
		<Field label="Username" bind:value={name} problem={nameField} {sent} autocomplete="nickname" />
		<Field label="Email" type="email" bind:value={email} problem={emailField} {sent} autocomplete="username" />
		<Field label="Password" type="password" bind:value={password} problem={passwordProblem} {sent} autocomplete="new-password" />
		<div class="actions"><button class="primary">Sign up</button></div>
		{#if error}<p role="alert">{error}</p>{/if}
	</form>

	<p>Have an account? <a href={otherWay}>Log in</a></p>
</div>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { call } from '#lib/live/api.ts';
	import { playerChanged } from '#lib/live/me.svelte.ts';

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let error = $state('');

	async function signUp(event: SubmitEvent) {
		event.preventDefault();
		try {
			await call('POST', '/signup', { name, email, password });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			return;
		}
		// This browser's other tabs now play as this account, too.
		playerChanged();
		goto('/');
	}
</script>

<svelte:head>
	<title>Sign up · Vo</title>
</svelte:head>

<div class="narrow">
	<h1>Sign up</h1>

	<form class="stack" onsubmit={signUp}>
		<div class="field"><label>Name <input bind:value={name} required autocomplete="nickname" /></label></div>
		<div class="field">
			<label>Email <input type="email" bind:value={email} required autocomplete="username" /></label>
		</div>
		<div class="field">
			<label>
				Password
				<input type="password" bind:value={password} required minlength="8" maxlength="128" autocomplete="new-password" />
			</label>
		</div>
		<div class="actions"><button class="primary">Sign up</button></div>
		{#if error}<p role="alert">{error}</p>{/if}
	</form>

	<p>Have an account? <a href="/login">Log in</a></p>
</div>

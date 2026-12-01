<script lang="ts">
	import { goto } from '$app/navigation';
	import { call } from '#lib/live/api.ts';
	import { playerChanged } from '#lib/live/me.svelte.ts';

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
		// This browser's other tabs now play as this account, too.
		playerChanged();
		goto('/');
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

	<p>New here? <a href="/signup">Sign up</a></p>
</div>

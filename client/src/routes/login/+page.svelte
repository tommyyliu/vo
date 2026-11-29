<script lang="ts">
	import { goto } from '$app/navigation';

	let email = $state('');
	let password = $state('');
	let error = $state('');

	async function logIn(event: SubmitEvent) {
		event.preventDefault();
		const res = await fetch('/api/login', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email, password })
		});
		if (res.ok) goto('/');
		else error = await res.text();
	}
</script>

<svelte:head>
	<title>Log in · Vo</title>
</svelte:head>

<h1>Log in</h1>

<form onsubmit={logIn}>
	<p><label>Email <input type="email" bind:value={email} required autocomplete="username" /></label></p>
	<p>
		<label>
			Password
			<input type="password" bind:value={password} required autocomplete="current-password" />
		</label>
	</p>
	<p><button>Log in</button></p>
	{#if error}<p>{error}</p>{/if}
</form>

<p>New here? <a href="/signup">Sign up</a></p>

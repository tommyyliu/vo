<script lang="ts">
	import { goto } from '$app/navigation';

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let error = $state('');

	async function signUp(event: SubmitEvent) {
		event.preventDefault();
		const res = await fetch('/api/signup', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name, email, password })
		});
		if (res.ok) goto('/');
		else error = await res.text();
	}
</script>

<svelte:head>
	<title>Sign up · Vo</title>
</svelte:head>

<h1>Sign up</h1>

<form onsubmit={signUp}>
	<p><label>Name <input bind:value={name} required autocomplete="nickname" /></label></p>
	<p><label>Email <input type="email" bind:value={email} required autocomplete="username" /></label></p>
	<p>
		<label>
			Password
			<input type="password" bind:value={password} required minlength="8" maxlength="128" autocomplete="new-password" />
		</label>
	</p>
	<p><button>Sign up</button></p>
	{#if error}<p>{error}</p>{/if}
</form>

<p>Have an account? <a href="/login">Log in</a></p>

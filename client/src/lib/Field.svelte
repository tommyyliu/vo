<script lang="ts">
	// A form's field: its label, the input, and what's wrong with what's typed, said under it and
	// outlined in the alert colour. A problem can be one to say at once, or only once the field is
	// left or the form is sent, as `problem` decides (see lib/live/accountRules.ts).
	import type { HTMLInputAttributes } from 'svelte/elements';
	import type { Problem, Stage } from './live/accountRules';

	let {
		label,
		value = $bindable(''),
		problem,
		sent = false,
		...input
	}: {
		label: string;
		value?: string;
		problem?: Problem;
		/** Whether the form has been sent: every problem is said from then on. */
		sent?: boolean;
	} & Omit<HTMLInputAttributes, 'value'> = $props();

	const id = $props.id();
	let left = $state(false);
	const stage: Stage = $derived(sent ? 'sent' : left ? 'left' : 'typing');
	const said = $derived(problem?.(value, stage) ?? null);
</script>

<div class="field">
	<label>
		{label}
		<input
			bind:value
			{...input}
			class:broken={said}
			aria-invalid={said ? true : undefined}
			aria-describedby={said ? `${id}-problem` : undefined}
			onblur={() => (left = true)}
		/>
	</label>
	{#if said}<p class="problem" id="{id}-problem">{said}</p>{/if}
</div>

<style>
	.broken {
		border-color: var(--alert);
		box-shadow: inset 0 0 0 1px var(--alert);
	}

	.problem {
		margin: var(--space-1) 0 0;
		color: var(--alert);
		font-size: 0.875rem;
		font-weight: 500;
	}
</style>

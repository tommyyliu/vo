<script lang="ts">
	// The lessons: the rules, for now, and a card saying more are coming.
	import { RULES_LESSON } from '#lib/lessons/rulesLesson.ts';
</script>

<svelte:head>
	<title>Lessons · Vo</title>
</svelte:head>

<h1>Lessons</h1>

<ul class="lessons">
	<li>
		<a class="lesson" href="/lessons/rules/1">
			<h2>Rules</h2>
			<p>{RULES_LESSON.map(({ title }) => title).join(' · ')}</p>
		</a>
	</li>
	<li class="lesson soon">
		<h2>More lessons</h2>
		<p>Coming soon</p>
	</li>
</ul>

<style>
	.lessons {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(24rem, 100%), 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lesson {
		display: block;
		height: 100%;
		padding: var(--space-4);
		border: 1px solid var(--line);
		border-radius: 1rem;
		text-decoration: none;
	}

	a.lesson:hover {
		background: var(--panel);
	}

	.lesson h2 {
		margin-bottom: var(--space-2);
	}

	.lesson p {
		margin: 0;
		color: var(--ink-quiet);
	}

	.soon {
		border-style: dashed;
		color: var(--ink-quiet);
	}
</style>

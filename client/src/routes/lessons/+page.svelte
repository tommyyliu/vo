<script lang="ts">
	// The lessons: the rules, the problems (Simple Life and Death, under construction), and a card
	// saying more are coming.
	import { RULES_LESSON } from '#lib/lessons/rulesLesson.ts';
	import UnderConstruction from '#lib/UnderConstruction.svelte';
	import { PROBLEMS, SET_NAME } from '#lib/problems/problems.ts';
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
	<li>
		<a class="lesson" href="/lessons/problems/1">
			<h2>{SET_NAME}</h2>
			<p>{PROBLEMS.length} problems to try</p>
			<p class="badge"><UnderConstruction /></p>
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

	.lesson .badge {
		margin-top: var(--space-3);
	}

	.soon {
		border-style: dashed;
		color: var(--ink-quiet);
	}
</style>

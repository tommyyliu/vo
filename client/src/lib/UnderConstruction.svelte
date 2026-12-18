<script lang="ts">
	// A badge for something not finished: a strip of hazard stripes and the words, as a road sign
	// would put it, so it's seen as unfinished before it's read.
</script>

<span class="under-construction"><span aria-hidden="true">🚧</span> Under construction</span>

<style>
	.under-construction {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		padding: 0.15em 0.6em 0.15em 0.45em;
		border: 2px solid transparent;
		border-radius: 999px;
		background:
			linear-gradient(var(--panel), var(--panel)) padding-box,
			repeating-linear-gradient(-45deg, #e8b400 0 6px, #1f1f1f 6px 12px) border-box;
		color: var(--ink);
		font: 600 0.8125rem / 1.4 var(--text);
		letter-spacing: normal;
		white-space: nowrap;
	}
</style>

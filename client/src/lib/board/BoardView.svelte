<script lang="ts">
	// The board: the painter's SVG at whatever size the board is given, and the pointer. It draws a
	// scene, or a move being aimed over the scene of the board after it. It knows no rules: it reports
	// points in board units, and the page asks the rules.
	import { onMount } from 'svelte';
	import { side, type Look } from './looks';
	import { paintAim, paintBoard, paintLastMove, paintRemoved } from './paint';
	import type { AimMarks, BoardScene, Color, Point } from './scene';

	interface Props {
		scene: BoardScene;
		look: Look;
		/** A move being aimed: the scene of the board after it, and what to mark. */
		aim?: { after: BoardScene; marks: AimMarks } | null;
		/** The side to play, which the board's label names. Null once nobody is to play. */
		turn?: Color | null;
		/**
		 * How the board rings whose move it is. `side` rings it in the settled shade of the side to
		 * play, for two players at one board; `yours` in ink, standing off the board, for a player
		 * online on their own move; null not at all.
		 */
		ring?: 'side' | 'yours' | null;
		/** Where the pointer aims, in board units, at most once a frame; null when it aims off the board. */
		onaim?: (at: Point | null) => void;
		/** A click, a tap, or a finger lifted, here. Without it the board takes no input. */
		onplay?: (at: Point) => void;
		/** A message over the board for a moment, such as a refused move. Each new object shows again. */
		notice?: { text: string } | null;
	}

	let { scene, look, aim = null, turn = null, ring = 'side', onaim, onplay, notice = null }: Props = $props();
	/** Starts the ids of the SVG elements this board defines, so they are unique on the page. */
	const id = $props.id();

	const LIFT = 44; // CSS px between a fingertip and the stone it aims
	const HOLD_MS = 250; // a finger held still this long aims, as a sliding one does
	const SLIDE_PX = 8; // a finger that moves further than this is sliding

	let host: HTMLDivElement;
	let layer: SVGGElement;
	/** The board's width on screen, which line widths are scaled to. */
	let px = $state(0);
	/** The scene last drawn. What a move removed fades out once, when its scene first appears. */
	let shown: BoardScene | null = null;
	/** The notice on show, gone after a moment. */
	let showing = $state<{ text: string } | null>(null);

	$effect(() => {
		if (!notice) return;
		showing = notice;
		const timer = setTimeout(() => (showing = null), 2500);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (!px) return;
		const view = { px, id };
		if (aim) {
			layer.innerHTML = paintAim(aim.after, aim.marks, look, view);
			return;
		}
		const fresh = scene !== shown;
		shown = scene;
		layer.innerHTML =
			paintBoard(scene, look, view) +
			(fresh ? paintRemoved(scene, look, view) : '') +
			paintLastMove(scene, look, view);
	});

	// ---- The pointer ----
	//
	// A mouse or a pen aims at its tip, and a click plays there. A finger hides what it touches, so a
	// quick tap plays under it without aiming. Held or slid, it aims above itself so the stone stays in
	// view, and lifting plays exactly the point aimed at. When that point is off the board nothing is
	// aimed and lifting plays nothing, so sliding off the board takes a move back before it is played.

	/** The finger on the board, if any: its pointer, and where it went down and is now, in client px. */
	let finger: { id: number; fromX: number; fromY: number; x: number; y: number } | null = null;
	/** Whether the finger aims yet, after a hold or a slide. */
	let lifted = false;
	let hold: ReturnType<typeof setTimeout> | undefined;
	/** The point the next frame reports, which is also the point a lifted finger plays. */
	let pending: Point | null = null;
	let frame = 0;

	/** Reports `at` on the next frame, so a burst of pointer events asks the rules once. */
	function aimAt(at: Point | null): void {
		pending = at;
		if (!frame) {
			frame = requestAnimationFrame(() => {
				frame = 0;
				onaim?.(pending);
			});
		}
	}

	/** The board point at a place on screen, or null off the board. */
	function boardPoint(clientX: number, clientY: number): Point | null {
		const box = host.getBoundingClientRect();
		const x = (clientX - box.left) / box.width;
		const y = (clientY - box.top) / box.height;
		return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
	}

	/** Where a lifted finger aims. */
	const above = (f: { x: number; y: number }) => boardPoint(f.x, f.y - LIFT);

	function lift(): void {
		clearTimeout(hold);
		lifted = true;
		if (finger) aimAt(above(finger));
	}

	function letGo(): void {
		clearTimeout(hold);
		finger = null;
		lifted = false;
		aimAt(null);
	}

	function onpointerdown(e: PointerEvent): void {
		if (!onplay || e.pointerType !== 'touch' || finger) return;
		finger = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: e.clientX, y: e.clientY };
		lifted = false;
		try {
			host.setPointerCapture(e.pointerId);
		} catch {
			// A pointer that is already gone has nothing to capture.
		}
		hold = setTimeout(lift, HOLD_MS);
	}

	function onpointermove(e: PointerEvent): void {
		if (!onplay) return;
		if (e.pointerType !== 'touch') {
			aimAt(boardPoint(e.clientX, e.clientY));
			return;
		}
		if (e.pointerId !== finger?.id) return;
		finger.x = e.clientX;
		finger.y = e.clientY;
		if (lifted) aimAt(above(finger));
		else if (Math.hypot(finger.x - finger.fromX, finger.y - finger.fromY) > SLIDE_PX) lift();
	}

	function onpointerleave(e: PointerEvent): void {
		if (e.pointerType !== 'touch') aimAt(null);
	}

	function onpointerup(e: PointerEvent): void {
		if (!onplay) return;
		if (e.pointerType !== 'touch') {
			const at = boardPoint(e.clientX, e.clientY);
			if (e.button === 0 && at) onplay(at);
			return;
		}
		if (e.pointerId !== finger?.id) return;
		const at = lifted ? pending : boardPoint(e.clientX, e.clientY);
		letGo();
		if (at) onplay(at);
	}

	function onpointercancel(e: PointerEvent): void {
		if (e.pointerId === finger?.id) letGo();
	}

	onMount(() => {
		const resize = new ResizeObserver(() => (px = host.clientWidth));
		resize.observe(host);
		return () => {
			resize.disconnect();
			cancelAnimationFrame(frame);
			clearTimeout(hold);
		};
	});
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the board takes no keyboard play yet) -->
<div
	class="board"
	class:playable={!!onplay}
	class:turn={ring === 'side' && turn !== null}
	class:yours={ring === 'yours'}
	style:--turn={ring === 'side' && turn !== null ? side(look, turn).settled : null}
	bind:this={host}
	role="img"
	aria-label={turn === null ? 'Voronoi Go board' : `Voronoi Go board: ${turn === 'B' ? 'Black' : 'White'} to play`}
	{onpointermove}
	{onpointerleave}
	{onpointerdown}
	{onpointerup}
	{onpointercancel}
>
	<svg viewBox="0 0 1 1" aria-hidden="true"><g bind:this={layer}></g></svg>
	{#key showing}
		{#if showing}
			<p class="notice" role="status">{showing.text}</p>
		{/if}
	{/key}
</div>

<style>
	.board {
		position: relative;
		aspect-ratio: 1 / 1;
		width: 100%;
	}

	/* A press is a placement gesture, never a selection, a callout or a scroll. */
	.board.playable {
		cursor: crosshair;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: pinch-zoom;
	}

	/* Whose move it is, where the eye is when a stone is placed: a ring round the board, in the side's
	   colour, or in ink on your own move online. A gap the page's colour keeps it off the board, so
	   land or a stone at the edge never seems to run into it. The two fill the room a board keeps
	   round itself, --ring-room (app.css). */
	.board.turn,
	.board.yours {
		box-shadow:
			0 0 0 calc(var(--ring-room) / 2) var(--page),
			0 0 0 var(--ring-room) var(--ring);
		transition: box-shadow 150ms ease;
	}

	.board.turn {
		--ring: var(--turn);
	}

	.board.yours {
		--ring: var(--ink);
	}

	svg {
		display: block;
		width: 100%;
		height: 100%;
	}

	.notice {
		position: absolute;
		left: 50%;
		bottom: 16px;
		transform: translateX(-50%);
		margin: 0;
		max-width: calc(100% - 32px);
		padding: 8px 16px;
		border-radius: 8px;
		background: rgb(20 20 24 / 0.85);
		color: #fff;
		font-size: 14px;
		text-align: center;
		pointer-events: none;
		animation: notice 2.5s ease-in forwards;
	}

	@keyframes notice {
		0%,
		75% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.notice {
			animation: none;
		}
	}

	/* Stones a move took, drawn whole and then faded (paint.ts, paintRemoved). */
	:global(.vo-fade) {
		animation: vo-fade 450ms ease-in forwards;
	}

	@keyframes -global-vo-fade {
		to {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.vo-fade) {
			animation-duration: 1ms;
		}
	}
</style>

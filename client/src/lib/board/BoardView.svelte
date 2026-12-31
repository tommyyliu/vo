<script lang="ts">
	// The board: the painter's SVG at whatever size the board is given, and the pointer. It draws a
	// scene, or a move being aimed over the scene of the board after it. It knows no rules: it reports
	// points in board units, and the page asks the rules.
	//
	// Experimental, when chosen in the You menu (./boardSettings.svelte.ts): the board zooms. It shows
	// a window onto the board, the SVG's viewBox, and every point on screen is read through it. Its
	// mouse wheel, or a pinch, on a phone or a trackpad, zooms it about the pointer or the fingers; two
	// fingers dragged, on a phone, or sideways on a trackpad, move about. Scrolled out all the way,
	// the wheel scrolls the page again. Fit in the corner returns to the whole board. Zoomed
	// or not, a press plays just as it did.
	import { onMount } from 'svelte';
	import { boardSettings } from './boardSettings.svelte';
	import { side, type Look } from './looks';
	import { paintAim, paintBoard, paintLastMove, paintRemoved } from './paint';
	import type { AimMarks, BoardScene, Color, Point, Stone } from './scene';
	import { createTether, type BoardPointer } from './tether';
	import type { BoardModel } from './model';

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
		onaim?: (at: BoardPointer | null) => void;
		/** A click, a tap, or a finger lifted, here. Without it the board takes no input. */
		onplay?: (at: BoardPointer) => void;
		/** The position for placement guides. Setup edits stones directly. */
		placement: BoardModel | null;
		/** A message over the board for a moment, such as a refused move. Each new object shows again. */
		notice?: { text: string } | null;
	}

	let { scene, placement, look, aim = null, turn = null, ring = 'side', onaim, onplay, notice = null }: Props = $props();
	/** Starts the ids of the SVG elements this board defines, so they are unique on the page. */
	const id = $props.id();

	const LIFT = 44; // CSS px between a fingertip and the stone it aims
	const HOLD_MS = 250; // a finger held still this long aims, as a sliding one does
	const SLIDE_PX = 8; // a finger that moves further than this is sliding

	let host: HTMLDivElement;
	let layer: SVGGElement;
	/** The stones the last move took, over the board, fading out (paint.ts, paintRemoved). */
	let fadeLayer: SVGGElement;
	let fading = $state(false);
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

	// ---- Zooming ----

	/** How far in the board zooms. */
	const MAX_ZOOM = 4;
	const zoomable = $derived(boardSettings.zoomable);
	/** The part of the board in view: its top left corner, in board units, and how far in it's zoomed. */
	let shownPart = $state({ scale: 1, x: 0, y: 0 });
	$effect(() => {
		if (!zoomable) shownPart = { scale: 1, x: 0, y: 0 };
	});
	const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

	/** Shows the board `scale` times as big, with (x, y) at the top left, kept on the board. */
	function showPart(scale: number, x: number, y: number): void {
		const s = clamp(scale, 1, MAX_ZOOM);
		const span = 1 / s;
		shownPart = { scale: s, x: clamp(x, 0, 1 - span), y: clamp(y, 0, 1 - span) };
	}

	/** Zooms to `scale`, keeping the point at (fx, fy) of the board's box, as fractions of it, where it is. */
	function zoomAround(scale: number, fx: number, fy: number): void {
		const { scale: s, x, y } = shownPart;
		const s2 = clamp(scale, 1, MAX_ZOOM);
		showPart(s2, x + fx / s - fx / s2, y + fy / s - fy / s2);
	}

	/** Where a place on screen falls in the board's box, as fractions of it across and down. */
	function inBox(clientX: number, clientY: number): [number, number] {
		const box = host.getBoundingClientRect();
		return [(clientX - box.left) / box.width, (clientY - box.top) / box.height];
	}

	/**
	 * A wheel, or a trackpad: up and down, or a pinch (which comes with Ctrl held), zooms about the
	 * pointer; sideways moves about, zoomed in. Scrolled out at the board's full size, it's the page's
	 * again, so the page still scrolls past a board.
	 */
	function onwheel(e: WheelEvent): void {
		if (!zoomable) return;
		const box = host.getBoundingClientRect();
		const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.height : 1;
		const pinch = e.ctrlKey || e.metaKey;
		const sideways = !pinch && Math.abs(e.deltaX) > Math.abs(e.deltaY);
		if (sideways) {
			if (shownPart.scale === 1) return;
			e.preventDefault();
			const { scale, x, y } = shownPart;
			showPart(scale, x + (e.deltaX * unit) / box.width / scale, y);
			return;
		}
		if (!pinch && e.deltaY > 0 && shownPart.scale === 1) return;
		e.preventDefault();
		// A trackpad's pinch comes in small steps; a mouse wheel's notch, a big one, kept to a gentle zoom.
		const step = clamp(e.deltaY * unit, -25, 25);
		zoomAround(shownPart.scale * Math.exp(-step * 0.01), ...inBox(e.clientX, e.clientY));
	}

	/** The fingers on the board, by pointer, where they are now, while the board zooms. */
	const touches = new Map<number, { x: number; y: number }>();
	/** Two fingers pinching: how far apart they started, the zoom then, and the board point between them. */
	let pinch: { distance: number; scale: number; at: Point } | null = null;
	/** Whether the fingers on the board pinched, so lifting the last of them plays nothing. */
	let pinched = false;

	/** The two fingers on the board: how far apart they are, and the point between them, on screen. */
	function twoFingers(): { distance: number; x: number; y: number } {
		const [a, b] = [...touches.values()];
		return { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
	}

	function startPinch(): void {
		cancelGrab();
		letGo();
		pinched = true;
		const { distance, x, y } = twoFingers();
		const [fx, fy] = inBox(x, y);
		const { scale, x: left, y: top } = shownPart;
		pinch = { distance: Math.max(distance, 1), scale, at: { x: left + fx / scale, y: top + fy / scale } };
	}

	/** Zooms by how far the fingers have spread, and keeps the point between them under them. */
	function movePinch(): void {
		if (!pinch) return;
		const { distance, x, y } = twoFingers();
		const [fx, fy] = inBox(x, y);
		const scale = clamp((pinch.scale * distance) / pinch.distance, 1, MAX_ZOOM);
		showPart(scale, pinch.at.x - fx / scale, pinch.at.y - fy / scale);
	}

	function capture(e: PointerEvent): void {
		try {
			host.setPointerCapture(e.pointerId);
		} catch {
			// A pointer that is already gone has nothing to capture.
		}
	}

	/** A finger down while the board zooms: the second starts a pinch. True when the board's own play should ignore it. */
	function touchDown(e: PointerEvent): boolean {
		if (!zoomable || e.pointerType !== 'touch') return false;
		touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (touches.size === 2) {
			startPinch();
			capture(e);
		}
		return touches.size > 1 || pinched;
	}

	/** A finger moving while the board zooms. True when it's pinching, so the board's own play ignores it. */
	function touchMove(e: PointerEvent): boolean {
		const touch = touches.get(e.pointerId);
		if (!touch) return false;
		touch.x = e.clientX;
		touch.y = e.clientY;
		if (pinch) movePinch();
		return pinched;
	}

	/** A finger lifted or lost while the board zooms. True when it was part of a pinch, so it plays nothing. */
	function touchUp(e: PointerEvent): boolean {
		if (!touches.delete(e.pointerId)) return false;
		if (touches.size < 2) pinch = null;
		const was = pinched;
		if (touches.size === 0) pinched = false;
		return was;
	}

	$effect(() => {
		if (!px) return;
		// Zoomed in, lines are drawn for the board's size as if it were all on screen, so they keep their width.
		const view = { px: px * shownPart.scale, id };
		if (aim) {
			layer.innerHTML = paintAim(aim.after, aim.marks, look, view);
			endFade();
			return;
		}
		const fresh = scene !== shown;
		shown = scene;
		layer.innerHTML = paintBoard(scene, look, view) + paintLastMove(scene, look, view);
		if (fresh) fade(paintRemoved(scene, look, view));
	});

	/** Shows the stones a move took over the board and fades them out, starting again if a fade is going on. */
	function fade(removed: string): void {
		endFade();
		if (!removed) return;
		fadeLayer.innerHTML = removed;
		// The class comes off and back on in two frames, so the animation starts over.
		requestAnimationFrame(() => (fading = true));
	}

	function endFade(): void {
		fading = false;
		if (fadeLayer) fadeLayer.innerHTML = '';
	}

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

	// A press on a friendly stone starts a drag. Releasing without dragging
	// leaves it selected for the next click, or releases an existing tether.
	const canTether = $derived(boardSettings.tether && !!placement && !!turn && !!onaim && !!onplay);
	let selected = $state.raw<{ on: BoardScene; stone: Stone } | null>(null);
	const anchor = $derived(canTether && selected?.on === scene ? selected.stone : null);
	const tether = $derived(anchor && placement && createTether(placement, anchor));
	let grab: { id: number; previous: typeof selected; fromStone: boolean; x: number; y: number } | null = null;

	$effect(() => {
		if (selected && !anchor) {
			selected = null;
			aimAt(null);
		}
	});

	function friendly(at: Point): Stone | undefined {
		return scene.stones.find((s) => s.c === turn && (s.x - at.x) ** 2 + (s.y - at.y) ** 2 <= scene.radius ** 2);
	}

	function selecting(e: PointerEvent): boolean {
		return !!grab?.fromStone && !lifted && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) <= SLIDE_PX;
	}

	function pointer(at: Point): BoardPointer {
		return tether ? { ...at, tether } : at;
	}

	function cancelGrab(): void {
		if (grab && anchor) selected = grab.previous;
		grab = null;
	}

	function release(e: KeyboardEvent): void {
		if (e.key !== 'Escape' || !anchor) return;
		selected = null;
		letGo();
	}

	/** Reports `at` on the next frame, so a burst of pointer events asks the rules once. */
	function aimAt(at: Point | null): void {
		pending = at;
		if (!frame) {
			frame = requestAnimationFrame(() => {
				frame = 0;
				onaim?.(pending ? pointer(pending) : null);
			});
		}
	}

	/** The board point at a place on screen, through the part of the board in view, or null off the board. */
	function boardPoint(clientX: number, clientY: number): Point | null {
		const [fx, fy] = inBox(clientX, clientY);
		if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
		const { scale, x, y } = shownPart;
		return { x: x + fx / scale, y: y + fy / scale };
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
		if (touchDown(e)) return;
		if (canTether && e.button === 0 && !finger && !grab) {
			const at = boardPoint(e.clientX, e.clientY);
			const stone = at && friendly(at);
			if (stone || anchor) {
				grab = { id: e.pointerId, previous: selected, fromStone: !!stone, x: e.clientX, y: e.clientY };
				if (stone) {
					selected = { on: scene, stone };
					aimAt(null);
				}
				if (e.pointerType !== 'touch') capture(e);
			}
		}
		if (!onplay || e.pointerType !== 'touch' || finger) return;
		finger = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: e.clientX, y: e.clientY };
		lifted = false;
		capture(e);
		if (!grab?.fromStone) hold = setTimeout(lift, HOLD_MS);
	}

	function onpointermove(e: PointerEvent): void {
		if (touchMove(e)) return;
		if (!onplay) return;
		if (e.pointerType !== 'touch') {
			const at = boardPoint(e.clientX, e.clientY);
			aimAt(selecting(e) || (canTether && at && !grab && friendly(at)) ? null : at);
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
		if (touchUp(e)) return;
		const touch = e.pointerType === 'touch';
		const held = grab?.id === e.pointerId ? grab : null;
		const select = selecting(e);
		if (held) grab = null;
		if (!onplay || (touch ? e.pointerId !== finger?.id : e.button !== 0)) return;
		const at = touch && lifted ? pending : boardPoint(e.clientX, e.clientY);
		if (touch || anchor) letGo();
		if (held) {
			if (!anchor) return;
			if (!at) {
				selected = held.previous;
				return;
			}
			if (select) {
				if (held.previous?.stone === anchor) selected = null;
				return;
			}
		}
		if (at) onplay(pointer(at));
	}

	function onpointercancel(e: PointerEvent): void {
		touchUp(e);
		if (grab?.id === e.pointerId) {
			cancelGrab();
			aimAt(null);
		}
		if (e.pointerId === finger?.id) letGo();
	}

	onMount(() => {
		const resize = new ResizeObserver(() => (px = host.clientWidth));
		resize.observe(host);
		// Not passive, so a scroll that zooms or moves the board doesn't scroll the page as well.
		host.addEventListener('wheel', onwheel, { passive: false });
		return () => {
			host.removeEventListener('wheel', onwheel);
			resize.disconnect();
			cancelAnimationFrame(frame);
			clearTimeout(hold);
		};
	});
</script>

<svelte:window onkeydown={release} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the board takes no keyboard play yet) -->
<div
	class="board"
	class:playable={!!onplay}
	class:zoomable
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
	<svg viewBox="{shownPart.x} {shownPart.y} {1 / shownPart.scale} {1 / shownPart.scale}" aria-hidden="true">
		<g bind:this={layer}></g>
		{#if anchor && tether}
			<g class="tether" pointer-events="none">
				<path d={tether.path} fill="none" stroke={look.aim.ink} stroke-linecap="round"
					stroke-width="1.5" opacity={aim ? 0.4 : 0.65} vector-effect="non-scaling-stroke" />
				<circle cx={anchor.x} cy={anchor.y} r={scene.radius * 0.76} fill="none" stroke={side(look, anchor.c).mark}
					stroke-width="2" vector-effect="non-scaling-stroke" />
			</g>
		{/if}
	</svg>
	<svg
		class="removed"
		class:fading
		viewBox="{shownPart.x} {shownPart.y} {1 / shownPart.scale} {1 / shownPart.scale}"
		aria-hidden="true"
		onanimationend={endFade}><g bind:this={fadeLayer}></g></svg
	>
	{#if zoomable && shownPart.scale > 1}
		<!-- The wheel and a pinch zoom; this only goes back to the whole board. A press on it is its own,
		     not a move on the board under it. -->
		<button
			class="zoom"
			onpointerdown={(e) => e.stopPropagation()}
			onpointerup={(e) => e.stopPropagation()}
			onpointermove={(e) => e.stopPropagation()}
			onclick={() => showPart(1, 0, 0)}>{shownPart.scale.toFixed(1)}× · Fit</button
		>
	{/if}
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

	/* Zoomable, two fingers are the board's, to pinch, not the page's. */
	.board.zoomable {
		touch-action: none;
	}

	/* Back to the whole board, small and quiet in the board's top right corner while zoomed. */
	.zoom {
		position: absolute;
		top: 8px;
		right: 8px;
		min-width: 2rem;
		min-height: 2rem;
		padding: 0 0.5rem;
		border-radius: 999px;
		background: rgb(20 20 24 / 0.7);
		color: #fff;
		font-size: 0.875rem;
		line-height: 1;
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

	/* Stones a move took, drawn whole over the board and then faded (paint.ts, paintRemoved). */
	.removed {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.removed.fading {
		animation: vo-fade 450ms ease-in forwards;
	}

	@keyframes vo-fade {
		to {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.removed.fading {
			animation-duration: 1ms;
		}
	}
</style>

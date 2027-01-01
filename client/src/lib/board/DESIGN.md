# How Vo draws a board

The first question a player should be able to answer is **which stones are connected?**
The same position should give the same answer in play, a move preview, analysis
and a shared review. A different screen size or colour scheme can change the
emphasis, never the answer.

## Decisions in the client

### Let the rules decide what touches

The [rules](../../../../rules/spec/RULES.md) give each stone the land nearest
its centre. Same-coloured cells connect across a shared edge. Meeting at just
one point gives no connection there. A group can still connect elsewhere.

[The model](model.ts) takes cells and edges from the rules. It keeps the cells
for filling land and joins the edges between opposing colours into lines. We
call this boundary the *front*. Omitting edges inside a group lets a player
follow a continuous patch of colour.

[The scene](scene.ts) carries that geometry in the unit square. [The painter](paint.ts)
turns it into SVG. Keep the rules' coordinates and adjacency through this step.
Rounding a coordinate for display can turn a point into a short edge if we
feed that coordinate back into the rules. Use the original analysis for
group selection, captures and scoring.

### Give each visual cue one job

| Cue | Meaning and reason |
| --- | --- |
| Land colour | Identifies the owner. Slate blue belongs to Black and sand to White in the default light look. The dark look keeps that pairing. |
| Deeper shade of the same colour | Marks settled land, where no legal placement can get closer. A second shade keeps ownership visible. Settlement of part of a group alone does not decide its fate. |
| Line between colours | Separates opponents. Each side fills its cells first, then one shared stroke covers the join. Stones sit on top, with rims inside the discs so their visible extent matches their legal size. |
| Ring inside a stone | Identifies the last move if the stone still stands. A pass or a stone taken on placement leaves no ring. |
| Ring around the board | Signals whose turn it is when the view requests it. A gap keeps it separate from land and stones at the edge. |
| Balance bar | Shows each side's share of the board. The mark includes komi, so players can judge the lead without mentally adjusting the areas. |

Keep the colour roles in [looks.ts](looks.ts). A look can change the palette
without changing the geometry. [Settled shading](settled.ts) uses the legal
placement set. The painter clips it to each side's land, so the shading can
cross a boundary without carrying one side's colour into the other.

### Scale strokes with the stones, within limits

[Board size](sizes.ts) counts stone diameters across the square. The standard
is 12 and the supported range is 9–19. [The game table](../Table.svelte) fits
the square around the seats, controls and balance bar. [BoardView](BoardView.svelte)
uses its measured width in CSS pixels. When zoomed, multiply by the zoom factor
to get the width of the whole board at that scale.

For the current looks, divide that effective width by the board size to get
the stone diameter. Divide the diameter by 16 and clamp to 2–4 px to get the
front width. The floor keeps the line legible on a phone. The 4 px cap leaves
more room for a narrow connection on a large board or when zoomed in. It
changes the old 5 px treatment only for stones wider than 64 px.

| Effective width | Size | Stone diameter | Front width |
| ---: | ---: | ---: | ---: |
| 312 px | 12 | 26 px | 2 px |
| 600 px | 12 | 50 px | 3.125 px |
| 720 px | 9 | 80 px | 4 px |
| 720 px | 12 | 60 px | 3.75 px |
| 720 px | 19 | 37.9 px | 2.37 px |

The common scale in [`unit`](paint.ts) runs from 40% to 100% of the widths
in a look. This also keeps stone rims and marks in proportion. A change meant
only for the front belongs in the front calculation. For example, changing a
look's reference width from 5 to 4 would also drop its minimum to 1.6 px.

### Distinguish a point contact from a narrow connection

At an exact crosscut four arms meet at one point. Neither diagonal connects
there. Joining whichever arms arrive first can produce two rounded elbows,
and reversing the stone order can change the apparent connection. The model
joins edges only when they separate the same two groups. This keeps a point
contact sharp even when neighbouring cells disagree slightly about its
coordinates. A group can also connect elsewhere, so every line still stops
at a junction. This includes a loop returning to the junction and a preview
where only two of the four arms are new.

At a near crosscut, a real shared edge can be thinner than the stroke. We
round **all ordinary bends uniformly** so a narrow connection is easier to
see. One inset per view keeps the drawing predictable as a stone moves and
avoids having to choose which nearby corners should be treated as a pair.

The painter starts a quadratic curve one *inset* before a bend and ends it
the same distance past the bend. The vertex is the control point. For a
stroke of width `w` in CSS pixels, use `inset = √2 × (w + 2.5 px)`. At a
right angle the curve's midpoint retreats by `inset / (2√2)`. Two opposing
bends therefore leave about 2.5 px of visible land after subtracting the two
half strokes, even as the length of the shared edge approaches zero.

That gap is a target for right angles. Other angles give different gaps.
Limit the inset to half the shorter adjacent segment so neighbouring curves
cannot run past each other. Leave open endpoints in place and round through
the seam of a closed ring.

The stroke alone can leave a sliver of the old polygon visible. The painter
closes each curve back along the original edges and adds that wedge to both
sides' cells. SVG's even-odd rule swaps the colour inside the wedge for both
the open fill and the settled clip. A preview dash follows the half of each
curve belonging to its new edge, keeping the gap clear before and after play.

### Show a move in context

- **Aiming.** Show the resulting position. A ghost stone shows the snapped
  placement, dashes identify the newly added front, and crosses identify stones
  the move takes. This makes the consequence readable before committing.
- **Captures.** Fade the removed stones over the new position in a separate SVG.
  Animating inside the live board left stale patches on iOS Safari. A redraw
  for a size or look change should not replay a capture.
- **[Marking](marking.ts).** Recompute land without the marked stones, then
  overlay them faded and crossed. The visible land agrees with the proposed score.
- **[Small previews](BoardGlance.svelte).** Keep ownership, stones and the last
  move. Omit the front and settled shading, which crowd the stones at this scale.

### Tethered placement (experimental)

Turn this on under **You → Experimental**. Click a friendly stone to select
it for the next move or drag straight from it. The ring on the stone marks
the anchor. The surrounding outline shows where the next centre can fit
and keep a direct connection, given the current walls and stones.
Select the same stone again or press Escape to release it. A change of
position clears the selection. Setup and dead-stone marking keep their
ordinary gestures.

**Open space.** Let `D` be a stone diameter, `s` the separation of the two
centres, and `m` their midpoint. Every other legal centre must be at least
`D` from both. Averaging the two squared distances gives a lower bound of
`D² − s²/4` on its squared distance from `m`. For `s < √2 D` that exceeds
`s²/4`, so the two stones own a neighbourhood of the midpoint together
and share a positive length of edge. At equality a crosscut is possible.
We reserve 0.00001 board units for numerical tolerances and pull the
outer limit another `D/60` toward the anchor. The latter is one pixel on
a 720 px size 12 board. With both opponents touching in a symmetric
crosscut, the visible gap grows from about 2.5 to 4.4 px. A fraction of
the diameter keeps the move independent of screen size and zoom. This
fast test guarantees the edge while both stones remain.

**Extra reach.** Two stones flush against one wall can stay connected just
under `√3 D` apart. Nearby stones can also prevent a cut. We look for a
stretch of shared edge where every existing stone and every legal new
centre is strictly farther away than the pair. Adding stones can only
shrink the set of legal cuts. Removing a blocker can reopen one.

Apply the same inset by testing the connection at the proposed centre
and again `D/60` farther out on the same ray. Only the played centre has
to fit. This lets it sit flush against a wall or stone. Always test the
played centre itself because protected areas can be disconnected.

For extra reach we let a hypothetical cutter come 0.00001 board units
closer to every stone and 0.000005 closer to a wall. Those allowances are
100 and 50 times the rules' coordinate tolerance. On a size 12 board a
cut once fit between three stones only because the rules allow a tiny
overlap. Checking the ordinary intersection points missed that opening.
We therefore compute the intersections and wall projections with the extra
room included, caching the existing intersections when the anchor is
selected. The player's stone still snaps at its actual size.

[The connection test](connection.ts) writes the bisector as `m + t u`,
where `u` is a perpendicular unit vector. Subtracting squared distances
cancels the quadratic term, so each competing centre clips one end of
the interval for `t`. Start with the board and existing stones. Then check
the legal vertices that survive the move and the intersections introduced
by the new stone's exclusion circle.

Of the [nearest legal point candidates](../../../../rules/spec/LEMMAS.md)
only the projection onto the inset square remains to test. At a point of
the shared edge, call the distance to the pair `R`. A nearest cutter on a
smooth exclusion arc would have to be a radial projection from inside
that exclusion disc. With cutter clearance `C = D − 0.00001` its distance
would be at most `C − R` because the disc's centre is at least `R` away.
It would then be at most `C` from both stones and strictly closer to at
least one, so it cannot fit. A legal
projection onto the square excludes the midpoint of the remaining interval
and at least half its length. Continue until a protected stretch is found
or the interval collapses.

**Interaction.** [Tether snapping](tether.ts) traces the outline once per
selection. It tests the pointer itself, projections onto nearby boundaries
and the cached contour. A very narrow pocket can be missed by the outline,
so snapping to the closest protected point is approximate. Each proposed
placement must still pass the geometric test. [The aimer](aimer.ts) checks
that the pair shares an edge after the move. If a capture removes protection,
it tries the guaranteed range instead. No tethered placement can fall back
to unrestricted play. The selection stays local to the browser.

### Board sounds are an experiment

Choose **You → Experimental → Board sounds** to try the [sounds](sounds.ts).
The choice lives in this browser and starts off. A short pulse locates the
moment of play. Its rounded decay suggests the new cell spreading out around
the point. An earlier wood resonance dominated the contact and a layer of
filtered air sounded scratchy on repeat. This version uses a small pitch drop
and a widening stereo image instead. Both colours share the same sounds.

The pulse now pairs a lower body with a brief, brighter copy of the contact.
A capture starts one softer swell 108 ms later, panned towards the mean
horizontal position of the removed stones. Compare a single stone on the
left with a group of eight on the right. The bigger group sounds lower and
longer. Beyond eight the pitch stays put so the pickup stays short even
when a whole corner disappears. Both cues stay near centre for headphones.
Passes, aiming, undo, setup and history navigation stay quiet. In a live game
wait for a confirmed move. Loading the position or catching up after a
disconnect should never replay a burst of moves. Keep invitation and other
notification sounds independent of this setting.

## Checking changes

[Border Lab](https://vo-border-lab.lastingridge5.chatgpt.site) lets us compare
settings. Its 4× detail magnifies the finished drawing. Zooming in the game
recalculates the strokes. Use the [renderer tests](paint.test.ts) to check the
client against positions analysed by the rules.

Before changing the treatment, check both connecting colours and exact point
contact in tight, offset, crowded and acute positions. Reorder the same stones
and check that the junction stays the same. Test small and large boards,
light and dark looks, zoom, and the transition from aiming to playing.
Inspect at playing size first. Use the magnifier to explain what you saw.

When a decision changes, update its reason here and record the position or
screen size that made the difference. Keep experiments separate until they ship.

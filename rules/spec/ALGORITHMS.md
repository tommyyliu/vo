# Core algorithms

What the engine computes and why it works, without the code. Each entry names the lemmas
in [`LEMMAS.md`](LEMMAS.md) it relies on and where it lives. `n` is the stone count.

## Rules

### Capture by cell vertices

Whether a group lives looks like a question about infinitely many board points. A
placement's advantage over an owner is linear in the board point, so it peaks at a cell
vertex, and one strictly challenged vertex keeps a group alive.

- **Relies on:** A2, A3, A5. Comparisons are exact: an interval check, then exact rationals.
- **Cost:** a few vertices per cell, stopping at the first witness per group.
- **Code:** `rules/src/analysis.rs`, `numeric.rs`

### Legal space by enumerated features

The closest legal point to a query lies on one of a few feature types: the query itself,
a side of the inset, a point on an exclusion circle, or an intersection of those. So a
continuous set is searched through a finite candidate list.

- **Relies on:** A6, E7, N1.
- **Cost:** buckets keep each legality test near constant.
- **Code:** `rules/src/legal_set/`

### Voronoi cells by sorted clipping

Clip the square against bisectors in order of distance from the stone, and stop once the
next stone is more than twice the polygon's circumradius away. A cell has about six
neighbours, so most stones are never clipped.

- **Relies on:** A2, E4, N3.
- **Cost:** about 8 clips per cell instead of `n - 1`.
- **Code:** `rules/src/voronoi.rs`, `compute_cell`

### Cell reuse between positions

One new stone changes few cells. Each cell records the distance beyond which a new stone
cannot enter its clip sequence, and a child shares those cells with its parent.

- **Relies on:** E5, E8.
- **Cost:** recompute only the cells near the new stone.
- **Code:** `rules/src/voronoi.rs`, `compute`; `model.rs`, `shared_cells`

## Drawing

### The settled shape by radial boundaries

The board shades the settled points. The settled set is a union of one region per stone,
each star-shaped about its stone, so its outline is one distance per direction, solved in
closed form over the same feature types as legal space. Nothing samples a field and nothing
iterates to a root. Presentation only: captures are decided by the engine above.

- **Relies on:** A6, A15, A16, A17.
- **Code:** `client/src/lib/board/settled.ts`

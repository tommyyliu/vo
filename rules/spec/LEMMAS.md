# Lemmas

Everything here follows from [`FORMAL.md`](FORMAL.md). IDs are stable, and code
cites them in brackets, such as `[E5]`, at the shortcut they justify.

| prefix | meaning |
|---|---|
| A | properties of the game, in exact real arithmetic |
| E | engine shortcuts: why a faster computation gives the same answer |
| N | floating-point facts those shortcuts depend on |
| O | open: claimed or hoped for, and not proved |

Every lemma has a status. **Proved** has a complete written proof.
**Conditional** has one under assumptions it states. **Open** has none. Tests and
game comparisons can refute a lemma, and they never change its status to Proved.
None of these proofs has been machine-checked.

A1 to A21 have status Proved, for a valid position in exact arithmetic. The E and N
lemmas follow them, and the [open problems](#open-problems) are at the end.

## Terms

[`FORMAL.md`](FORMAL.md) states the rules without cells or groups. The lemmas use
both, defined here for a position `S`, which is valid when it meets rule 2.

- `d_S(x)` and `L(S)` are the `d(x)` of rule 3 and the `L` of rule 4 for `S`. A
  stone fits exactly where rule 2 allows it, so
  `L(S) = { p in C : ||p-s|| >= 2r for every s in S }`. Whether a center is
  legal does not depend on the color of the stone placed there.
- The cell of stone `s` is its closed Voronoi cell on the board:

  ```text
  V_s(S) = { x in D : ||x-s|| <= ||x-t|| for every t in S }.
  ```

- Two stones are adjacent when their cells share a boundary segment of positive
  length. Contact at only one point is not adjacency.
- A group is a connected component of same-color stones under adjacency, and the
  group's region is the union of its stones' cells. By [A18], a group's stones
  are exactly the stones sharing one region of rule 3, and the group's region is
  the closure of that region. In the lemmas, a group's region means the union.
- A legal center `p` challenges a point `x` when `||x-p|| < d_S(x)`, so a point
  is settled (rule 5) when nothing challenges it. A group is settled when every
  point of its region is settled, which by [A18] is when its stones are dead.

## A1. A stone's disk lies inside its cell

**Claim.** For every stone `s`, the closed radius-`r` disk centered at `s` lies
inside `V_s(S)` and inside the board.

**Proof.** Rule 2 places `s` at least `r` from every board edge, so its
disk is inside the board. For any point `x` with `||x-s|| <= r` and any other
stone `t`, the separation in rule 2 and the triangle inequality give

```text
||x-t|| >= ||s-t|| - ||x-s|| >= 2r - r = r >= ||x-s||.
```

Thus `s` is a nearest stone to every point of its disk. This also proves that
every cell has nonempty interior.

## A2. Voronoi cells are compact convex polygons

**Claim.** Each `V_s(S)` is a compact convex polygon.

**Proof.** Squaring `||x-s|| <= ||x-t||` cancels `||x||^2` and produces a linear
half-plane constraint. A cell is the intersection of the compact square `D`
with one such closed half-plane for every other stone. A finite intersection of
closed convex half-planes is a compact convex polygon. A1 makes it nonempty and
full-dimensional.

## A3. A cell change has a vertex witness

**Claim.** A legal placement center `p` takes positive area from `V_s(S)` if and
only if it is strictly closer than `s` to at least one vertex of `V_s(S)`.

**Proof.** Define

```text
Delta(x) = ||x-s||^2 - ||x-p||^2
         = 2 x.(p-s) + ||s||^2 - ||p||^2.
```

`Delta` is affine, and `p` is strictly closer exactly where `Delta > 0`. An
affine function reaches its maximum over a compact convex polygon at a vertex.
Therefore a positive value anywhere implies a positive value at a vertex.
Conversely, strict positivity at a vertex persists on a sufficiently small
positive-area portion of the full-dimensional cell.

## A4. The meaning and lower bound of rho

For a cell vertex `v`, define

```text
rho(s,v) = ||v-s||.
```

**Claim.** A center `p` witnesses a change at `v` exactly when
`||p-v|| < rho(s,v)`, and every cell vertex has `rho(s,v) >= r`.

**Proof.** The first statement is A3's strict distance comparison at `v`. By A1,
the open radius-`r` disk around `s` is in the interior of the cell. A cell
vertex is on the cell boundary, so it cannot lie inside that open disk.

`rho` is therefore a geometric threshold, not a floating-point tolerance.

## A5. Finite capture criterion

Let `delta(v) = dist(v,L(S))`, with `delta(v) = Infinity` when `L(S)` is empty.

**Claim.** A group `G` is settled exactly when

```text
delta(v) >= rho(s,v)
```

for every vertex `v` of every cell belonging to a stone `s` in `G`.

**Proof.** By A3 and A4, a legal center changes `V_s(S)` exactly when it lies in
the open disk `B(v,rho(s,v))` for at least one cell vertex. Such a legal center
exists exactly when the minimum distance from `v` to `L(S)` is strictly less
than `rho(s,v)`. Negating that existential statement for every cell in the
group gives the claimed non-strict inequality.

This is the mathematical basis of the capture test, `alive_groups_of` in
`analysis.rs`, and it involves no spatial sampling.

## A6. Closest legal centers occur on enumerated feature types

**Claim.** For a point `v` not already in `L(S)`, a closest point of `L(S)` is
one of the following:

1. A perpendicular projection onto an inset-board edge.
2. A radial projection onto a radius-`2r` exclusion circle.
3. An inset corner, circle-edge intersection, or circle-circle intersection.

Only candidates that satisfy every legal-placement constraint are retained.

**Proof.** `L(S)` is closed and bounded, so a closest point exists when it is
nonempty. A closest point not at a constraint junction lies in the relative
interior of one smooth boundary feature. First-order optimality makes the
point-to-boundary vector normal to that feature, giving a perpendicular line
projection or radial circle projection. If two or more independent constraints
are active, the point is a boundary intersection from item 3. These cases
exhaust the piecewise-line-and-circle boundary of `L(S)`.

For capture queries, A1 and A4 ensure a cell vertex is not a stone center, so
the required radial directions are defined.

## A7. How a move changes legal-placement space

**Claim.** Adding a legal stone at `q` changes the legal set by

```text
L(S union {q}) = L(S) minus B_open(q,2r).
```

Removing stones can only enlarge the legal set.

**Proof.** The new stone contributes exactly one new requirement,
`||p-q|| >= 2r`; every previous requirement remains. Removing a stone deletes
one requirement and cannot invalidate a previously legal center.

## A8. Settlement is monotone under addition and removal

Define the settled-point set

```text
Z(S) = { x in D : d_S(x) <= dist(x,L(S)) }.
```

**Claim.** Adding a stone can only enlarge `Z`; removing stones can only shrink
`Z`.

**Proof.** After adding a stone, `d_S(x)` can only decrease, while A7 says the
distance to the now-smaller legal set can only increase. Thus every previously
settled point remains settled. Removal reverses both inequalities: nearest-stone
distance can only increase and distance to legal space can only decrease. Hence
every previously unsettled point remains unsettled.

This is point-set monotonicity. It does not imply Voronoi-neighbor locality for
capture.

## A9. Removal cannot newly settle a surviving group

**Claim.** Removing any collection of stones cannot turn a previously
unsettled, fully surviving group into a settled group.

**Proof.** Choose an unsettled witness point `x` in the old region of the group.
If `x` belonged to surviving stone `s`, deleting other sites only removes
half-plane constraints from `V_s`, so `x` remains in `V_s`. By A8, `x` also
remains unsettled. If removal merges the group with another same-color group,
the merged group still contains this witness.

Consequences:

- Opponent captures can be found in one simultaneous batch.
- Rechecking for newly settled surviving opponent groups after removal is not
  necessary for correctness.
- Enemy removal may revive a mover group, so self-capture must be resolved after
  opponent removal rather than before it.

## A10. Territory locality does not imply capture locality

For a group `G`, define its witness-placement set from A5:

```text
W_G(S) = L(S) intersect
         union over s in G and vertices v of V_s of B_open(v,rho(s,v)).
```

**Claim.** If a new stone `q` takes positive area from an old cell `V_s`, then
the new cells of `q` and `s` share a positive-length boundary. Separately, if

```text
q is not in W_G(S),
W_G(S) is nonempty, and
W_G(S) is contained in B_open(q,2r),
```

then placing `q` settles `G` without `q` taking area from `G`.

**Proof.** For the first statement, within the old cell only `s` and `q` compete.
Both retain neighborhoods of their centers by A1, so any positive-area transfer
creates a separating portion of their perpendicular bisector. For the second
statement, `q` being outside `W_G(S)` means it does not challenge any cell of
`G`, by A3-A5. Its placement therefore does not take area from `G`. A7 removes
`B_open(q,2r)` from legal-placement space. The containment hypothesis removes
every member of the previously nonempty witness set, so A5 makes `G` settled.

Therefore only direct territory changes are Voronoi-local. Capture and
self-capture checks must be global unless a different, proved spatial index is
used.

## A11. The move transaction preserves stability

Call a position stable when it contains no settled group.

**Claim.** Starting from a stable position, every committed placement produced
by rule 6 is stable.

**Proof.** Rule 6 removes every opponent group settled in the provisional
position. Every surviving opponent group was unsettled before that removal and
remains unsettled by A9. Rule 6 then removes every settled mover group. Each
surviving mover group was unsettled before that removal and remains unsettled by
A9. Removing mover stones also cannot settle a surviving opponent group. Thus
neither color has a settled group when the move commits. A pass changes no
geometry and also preserves stability, including when a second pass ends the
game.

This proof is why resolving only the group containing the new stone is
insufficient.

## A12. Self-capture needs only one simultaneous batch

**Claim.** After opponent capture resolution, removing every settled mover group
simultaneously cannot cause another surviving mover group to become settled.

**Proof.** Every mover group not selected for self-capture is unsettled before
the selected groups are removed. It survives that removal, so A9 says it remains
unsettled. Therefore self-capture does not require an order-dependent cascade or
fixed-point computation.

## A13. Score partitions the board

**Claim.** With at least one stone, the sum of all cell areas is the area of the
board, namely `1`.

**Proof.** Every board point has at least one nearest stone, so the closed cells
cover `D`. Distinct cell interiors are disjoint. Cell overlaps occur only on
distance-tie boundaries, which have zero area. Therefore cell areas add to the
area of `D`.

## A14. Passing preserves score

**Claim.** A pass cannot change either player's score, so the scores after two
consecutive passes equal the scores immediately before the first pass.

**Proof.** Passing changes neither the stone set nor the radius. Voronoi cells
and their areas are functions only of those values, so every cell and score is
unchanged by either pass.

## A15. The settled set needs no Voronoi partition

**Claim.** With at least one stone,

```text
Z(S) = union over s in S of R_s(S),
R_s(S) = { x in D : ||x-s|| <= dist(x,L(S)) }.
```

**Proof.** If `x` lies in `R_s` for any stone `s`, then
`dist(x,L(S)) >= ||x-s|| >= d_S(x)`, because `d_S` is the minimum over all
stones; so `x` lies in `Z(S)`. Conversely, if `x` lies in `Z(S)`, choose a
nearest stone `s`. Then `||x-s|| = d_S(x) <= dist(x,L(S))`, so `x` lies in
`R_s`. A non-nearest stone only makes the test harder, never easier, so the
union may be taken over every stone without first deciding cell ownership.

Consequences:

- Locating the settled region needs no cells, no adjacency, and no groups.
- The regions may overlap; their union, not their sum, is the settled set. Since
  each `x` in `Z(S)` lies in `R_s` for its own nearest stone, the intersections
  `R_s ∩ V_s` do partition `Z(S)`.
- This is a statement about the settled point set only. It does not make capture
  local, and it does not weaken A10.

## A16. Each per-stone settled region is star-shaped and contains the disk

**Claim.** Fix a stone `s` and a unit vector `u`, and write `x(t) = s + t u`.
Then `h(t) = dist(x(t),L(S)) - t` is non-increasing, `h(0) >= 2r`, and

```text
{ t >= 0 : x(t) in R_s(S) } = [0, T(u)]    with  T(u) >= r.
```

`T(u) = r` exactly when `s + 2r u` is a legal center. `T(u)` may be infinite,
and because `D` is convex a ray leaves `D` once and never re-enters, so
truncating `T(u)` at the exit distance changes nothing inside `D`.

**Proof.** `dist(.,L(S))` is 1-Lipschitz, so for `t2 > t1`,
`dist(x(t2),L) <= dist(x(t1),L) + (t2-t1)`, hence `h(t2) <= h(t1)`. The
separation requirement of `s` itself removes the open disk `B(s,2r)` from
`L(S)`, giving `h(0) = dist(s,L(S)) >= 2r`. Since `h` decreases at rate at most
`2`, `h(t) >= 2r - 2t`, which is positive for `t < r`; monotonicity then makes
`{ h >= 0 }` an interval containing `0`, so `T(u) >= r`. If `s + 2r u` is legal
then `dist(x(r),L) <= ||r u - 2r u|| = r`, so `h(r) <= 0` and `T(u) = r`.
Conversely if `T(u) = r`, the realising legal center `c` satisfies
`||c - x(r)|| = r` and hence `||c-s|| <= 2r`, while legality forces
`||c-s|| >= 2r`; equality puts `c` on the ray, so `c = s + 2r u`.

Consequence: `R_s(S)` is star-shaped about `s` with a single-valued radial
boundary. Locating a two-dimensional level set becomes one scalar equation per
direction.

## A17. The radial boundary is a minimum of closed-form feature roots

**Claim.** With `s`, `u`, `x(t)` and `T(u)` as in A16,

```text
T(u) = min over c in L(S) of t_c,
t_c = ||c-s||^2 / (2 u.(c-s))   when u.(c-s) > 0, and infinity otherwise.
```

The minimum is attained by a point of the A6 candidate family, and each family
member has a closed-form root:

```text
exclusion circle, centre q    t = (4r^2 - ||s-q||^2) / (2(u.(s-q) -/+ 2r))
inset edge line X             t = (X - s_x) / (1 -/+ u_x), likewise for Y
vertex v of L(S)              t = ||v-s||^2 / (2 u.(v-s))
```

For `q = s` the first reduces to `t = r`, recovering A16's disk. A candidate is
admissible only when the point realising it is a legal center.

**Proof.** `dist(x(t),L) = min over c in L of ||x(t)-c||`, so `h = min_c h_c`
with `h_c(t) = ||x(t)-c|| - t`, each non-increasing because distance to a point
is 1-Lipschitz. Expanding `||x(t)-c||^2 = t^2` gives
`||s-c||^2 + 2t u.(s-c) = 0`, hence the displayed `t_c`. Since every `h_c` is
non-increasing and `h(T) = 0`, we get `h_c(T) >= 0` for every `c`, so
`T <= t_c` always, with equality at a minimiser. At `t = T` we have
`dist(x(T),L) = T >= r > 0`, so `x(T)` is not in `L(S)` and A6 applies: a
closest point belongs to the enumerated family. Substituting the closed-form
distance to a circle or to a line and setting it equal to `t` produces the
displayed roots; in the circle case the `t^2` terms cancel and the root is
linear in `t`.

Consequences:

- The boundary is computed without sampling and without iteration.
- Admissibility is decided by a legality test on the realising point, which is
  exactly the restriction of a full circle or full line to the surviving part of
  `boundary L(S)`. The boundary of `L(S)` never has to be constructed, so no
  enclosure combinatorics among three or more stones is ever enumerated.
- Every admissible candidate yields an upper bound on `T(u)`, so a partial scan
  is always safe; and `t_c >= ||c-s||/2` by the triangle inequality, so visiting
  candidates in increasing distance from `s` permits an exact early stop.

## A18. The regions of rule 3 are the groups' regions

**Claim.** Let `s` be a stone of color `c` in a valid position `S`, `R(s)` its
region from rule 3, and `G` its group. The stones whose centers lie in `R(s)` are
exactly the stones of `G`, the closure of `R(s)` is the union of `G`'s cells, and
`s` is dead exactly when `G` is settled.

**Proof.** Write `N(x)` for the stones at distance `d_S(x)` from `x`, and `U_c` for
the points belonging to `c`: those whose stones in `N(x)` all have color `c`.

*Cell interiors.* A point of `V_t(S)` that ties with another stone `u` lies on
their bisector, which bounds a half-plane containing the cell, so it is on the
cell's boundary. So an interior point `x` of `V_t(S)` has `N(x) = {t}` and is in
`U_c` when `t` has color `c`. The cell is a convex polygon whose interior
contains `t` (A1, A2), so each interior point is joined to `t` by a segment of
interior points, and each point of the cell is a limit of interior points.

*Where cells meet.* Let `y` have more than one nearest stone. Every other stone
is strictly farther from `y`, so a small disk around `y` meets only the cells of
`N(y)`. Their bisectors all pass through `y`, so there these cells are sectors
at `y`, each of positive angle since a cell has nonempty interior, filling the
disk, or its part inside the board, in turn. Neighboring sectors share a ray, so
the stones of `N(y)` are connected under adjacency.

*`G` lies in `R(s)`.* Let `t` and `u` be adjacent stones of `G`, sharing the
segment `sigma`. Another stone ties with `t` only on its own bisector with `t`, a
line other than `sigma`'s, so all but finitely many points `y` of `sigma` have
`N(y) = {t, u}` and lie in `U_c`. The segments from `t` to `y` and from `y` to
`u` run through the interiors of the two cells, so `t` and `u` are joined by a
path in `U_c`. Following adjacencies from `s` puts every stone of `G` in `R(s)`.

*`R(s)` lies in `G`'s cells.* Every point of a path `gamma` in `U_c` from `s` lies
in the cell of a stone of color `c`. So `gamma` is covered by two closed sets: the
union of `G`'s cells, which contains its start, and the union of the cells of the
other stones of color `c`. If `gamma` met the second, being connected it would
meet both at some point `y`, in the cell of a stone of `G` and in the cell of
another stone `h` of color `c`. Every stone of `N(y)` has color `c`, since `y` is
in `U_c`, and they are connected under adjacency, so `h` would be in `G`. So
`R(s)` lies in the union of `G`'s cells, and the only centers in it are `G`'s.

*Closure.* The union of `G`'s cells is closed and contains `R(s)`. The interior of
each cell of `G` lies in `R(s)`, being joined to its stone through `U_c`, and
the cell is the closure of its interior.

*Death.* The challenged points are a union over `p` of the open sets
`||x-p|| < d_S(x)`, so the settled points form a closed set. A closed set
contains `R(s)` exactly when it contains its closure, so every point of `R(s)` is
settled exactly when every point of `G`'s region is. QED

So stones sharing a region live and die together, and the rules need no notion
of a group.

## A19. A color's score is its stones' total cell area

**Claim.** The points belonging to a color (rule 3) differ from the union of that
color's cells by a set of zero area, and two cells overlap in zero area. So a
color's score (rule 7) is the sum of its stones' cell areas.

**Proof.** A point with more than one nearest stone lies on the bisector of two
stones, and finitely many lines have zero area. Every other point has a single
nearest stone `t`: it belongs to `t`'s color and lies in `V_t(S)` and in no other
cell. QED

With A13, the two colors' scores add up to the area of the board.

## A20. A stone lives while a stone of its color could join it

**Claim.** Let `s` be a stone of color `c` in a valid position `S`. Then `s` is
not dead exactly when, for some `p` in `L(S)`, adding a stone of color `c` at `p`
puts `p` in the region of `s`: the added stone would join `s`'s group.

So rule 5 can be read as: a stone lives while a stone of its color could still be
placed where it would connect to it through territory of its color.

**Proof.** Let `S'` be `S` with that stone added at `p`, and `G` the group of `s`
in `S`. By A18, `p` lies in the region of `s` in `S'` exactly when `p` and `s` are
in one group of `S'`.

1. *Adding a stone makes no old stones adjacent.* Old cells only shrink,
   `V_u(S')` inside `V_u(S)`, so a segment two of them share in `S'` was shared in
   `S`.
2. *`p` is adjacent in `S'` to an old stone `u` exactly when `p` challenges a
   point of `V_u(S)`.* Suppose their cells share a segment. It lies on the
   bisector of `p` and `u`, which is not a side of the board because `p` and `u`
   are in `C`. So all but finitely many of its points `y` are inside the board
   and have `u` as their only nearest stone in `S`. Stepping from such a `y` a
   little toward `p` gives a point still in `V_u(S)` and strictly nearer `p` than
   `u`, which `p` challenges. Conversely, suppose `p` challenges a point of
   `V_u(S)`. The challenged set is open, so `p` also challenges an interior point
   `x` of that cell. On the segment from `x` to `u`, inside the cell's interior,
   `||z-p||^2 - ||z-u||^2` is affine in `z`, negative at `x` and positive at `u`,
   so it vanishes at some `z`. Near `z` only `u` and `p` can be nearest in `S'`,
   so the bisector of `p` and `u` gives the two cells a shared segment through
   `z`.
3. *If `p` is adjacent to a stone of `G`, then `G` and `p` are one group of
   `S'`.* Suppose stones `u` and `w` of `G` share a segment in `S` but are not
   adjacent in `S'`. The points of the segment where `p` is no nearer than `u`
   form a sub-segment that both cells keep, so it is at most one point, and `p`
   challenges every other point of the segment. By fact 2, `p` is adjacent to
   both `u` and `w`. So every path of adjacencies within `G` survives in `S'` or
   detours through `p`.

If `p` and `s` are in one group of `S'`, take a path of adjacencies from `s` to
`p` and the last old stone `t` on it. The part from `s` to `t` is adjacent in
`S'`, hence in `S` by fact 1, so `t` is in `G`. By fact 2, `p` challenges a point
of `V_t(S)`, which is in `G`'s region, so `s` is not dead by A18. Conversely, if
`s` is not dead, A18 gives a `p` in `L(S)` challenging a point of a cell of some
`t` in `G`. By fact 2 `p` is adjacent to `t`, and by fact 3 it is in one group
with all of `G`. QED

## A21. What the rules imply without saying

**Claim.** For valid positions:

1. If `L(S)` is empty, every stone is dead: nothing challenges any point.
2. Self-capture is legal and global. The second removal of rule 6 can take the
   placed stone, its group, groups of the mover's elsewhere on the board, or
   several of these. A placement can kill a distant friendly group without
   taking area from it, by covering the last legal centers that challenged it.
3. A placement that only ties a point's nearest stone changes no area. Ties lie
   on bisectors, which have zero area (A19), and the inequality of rule 5 is
   strict.
4. A placement is a no-op, and counts as a pass, exactly when the placed stone is
   removed and no other stone is: rule 6 adds one stone and otherwise only
   removes. Stone counts do not decide this. A placement that adds one stone and
   removes one other leaves the count unchanged and the board changed, and it is
   a move.
5. Every placement that is not a no-op breaks a run of passes, so it restarts the
   count toward the two passes in a row of rule 7.
6. There is no ko or other repetition rule: rule 6 allows any legal center,
   whatever positions came before. No move follows the end of the game.
7. Komi is in the units of the scores, a fraction of the unit board: `k = 0.18`
   spots White eighteen percent of the board. Positive komi favors White.
8. Choosing the radius or a starting diagram sets up a game and is not a move. A
   diagram must meet rule 2.

**Proof.** Each item follows directly from the rules it names. QED

## Numerical policy

The claims A1 to A17 use exact arithmetic. JavaScript `Number` arithmetic does not
make them literally exact. In particular, the exact A5 comparison is

```text
delta(v) < rho(s,v)    // group has an escape
```

The implementation compares squared distances in two stages. First it encloses
each subtraction, square, sum, and final signed margin with outward-rounded
binary64 intervals. A strictly positive lower bound proves an escape; a
nonpositive upper bound proves capture. If the interval contains zero, it
reconstructs every input binary64 value as an exact dyadic rational and compares
the two squared distances with arbitrary-size integer arithmetic.

Thus the fast path carries an explicit rounding-error bound, while the fallback
settles every comparison exactly for the coordinates produced by the geometry
engine. Equality is not an escape because A5 requires a strict inequality. No
numeric tolerance is added to `rho`, and the former fixed capture deadband is
not part of the implementation or rules.

Legal-center membership admits a center at distance `2r - coordinateEpsilon`, so
the radius computed from A17 satisfies `T(u) >= r - coordinateEpsilon/2` rather
than `T(u) >= r` exactly. This affects the shaded settled region only. It does
not enter capture, which is decided by A5 through the comparison above.

A16 and A17 assume every stone carries the same radius `r`, so that every
exclusion circle has radius `2r`. The closed forms would have to be rederived
for a variant with per-stone radii.

## Engine lemmas

Notation: `n` is the stone count, `|x|` is Euclidean length, and `u = 2^-53` is unit
roundoff. A rounded operation returns `x(1 + t)` with `|t| <= u`, absent overflow and
underflow. Rounding is monotone: `x <= y` implies `rnd(x) <= rnd(y)`. The engine uses
no fused multiply-add, which WebAssembly emulates in software: each product and sum
rounds on its own.

### E4. Voronoi cutoff

*Status: Proved in exact arithmetic.* Used by `compute_cell`.

**Claim.** Let `P` be a polygon containing `s`, with circumradius `R` about `s`. If
`|o - s| > 2R`, the bisector of `s` and `o` does not cut `P`. If stones are visited by
non-decreasing distance, every later stone also satisfies this.

**Proof.** For `p` in `P`, `|p - o| >= |o - s| - |p - s| > 2R - R >= |p - s|`, so `P` is
strictly on `s`'s side. Clipping only shrinks `P`, so `R` does not increase, while
distance does not decrease. QED

### E5. Cell reuse

*Status: Proved.* Used by `compute`. This is a statement about the program, so it holds
for floating-point execution, not only in exact arithmetic.

**Definitions.** For stone `s` of ordered list `S`, `compute_cell` is a deterministic
program. Let `o_1, ..., o_k` be the stones it clips against, `d_j` their computed
distances with `d_0 = 0`, `P_j` the polygon after `j` clips, and `stop_j` the computed
value `2 R(P_j) + eps`. Let `reach(S, s)` be infinite if `P_k` is empty, otherwise
`max(d_k, stop_k)`.

**Claim.** Let `S'` be `S` with stone `p` appended, and let `D` be the computed distance
from `s` to `p`. If `D > reach(S, s)`, then the program on `S'` clips against exactly
`o_1, ..., o_k`, produces a bit-identical cell, and has the same `reach`.

**Proof.** A stone's sort key depends only on its distance from `s` and its index, and
appending leaves both unchanged for stones of `S`. The key of `p` sorts after `o_k`
because `D > d_k` (a NaN fails that test, so the claim does not apply). So the first `k`
visits are the same stones. Each clip depends only on the polygon and the two stones
involved, so by induction `P_j` and `stop_j` agree bit for bit, and the cutoff test at
each of those visits has the same outcome.

At visit `k + 1` the program on `S` either has no stones left or stops at `o_{k+1}` with
`d_{k+1} > stop_k`. On `S'` the visited stone is `o_{k+1}` or `p`, and both exceed
`stop_k`, so it stops. The sequence is therefore unchanged. Everything after the loop is
a function of `P_k`. Finite `reach` means `P_k` is non-empty, so the empty-polygon exit
is not involved. QED

**Chain.** Since `reach` is preserved, induction extends this across any number of
appended stones, so a cell reused for generations equals a fresh build. Removing stones
shifts indices, so the parent link is cleared by `with_stones` and only `place` sets it,
and only for an append.

Not cutting the final polygon would not be sufficient. A stone can cut an intermediate
polygon and be clipped away later, which gives the same shape with different rounding.

### E7. Threshold pruning and test order

*Status: Proved in exact arithmetic.* Used by `visit_candidates_within`.

**Claim.** (a) A stone at distance `a` from `q` with `|a - 2r| >= t` has its projected
candidate at distance at least `t` from `q`. (b) For pure predicates `A` and `B`, testing
`A` before `B` gives the same `exists c : A(c) and B(c)` as the opposite order.

**Proof.** (a) The candidate lies on the ray from the stone through `q` at distance `2r`
from the stone, so it is `|a - 2r| >= t` from `q`. When `a` is too small to give a
direction, all four candidates are `2r` from the stone and the same bound holds up to `a`.
(b) Conjunction of pure predicates is commutative. QED

The code tests `a^2` against the squares of `(2r + t)(1 + 1e-12)` and
`max(2r - t, 0)(1 - 1e-12)`, skipping only outside them. On a unit board rounding is near
`1e-16`, so a skipped stone's candidate cannot pass the comparison it was spared.

Part (b) does not cover a visitor that records what it sees, so such a visitor must run
after the legality test: `VISIT_FIRST` is false for it.

### E8. Derived data on a position

*Status: Proved.* Used by `Position::legal_index`, `shared_cells` and
`adopt_legal_index`.

**Claim.** A cached value computed from `(r, stones)` by a deterministic function equals a
fresh computation, provided it is discarded whenever those inputs change.

**Proof.** A deterministic function of equal inputs gives equal results. Stones change only
through `with_stones` and the constructors, which all reset the
caches, and `adopt_legal_index` is called only when no self-capture changed the stones. QED

### E10. The vertex grid replaces the exact test's vertex scan

*Status: Proved.* Used by `VertexBuckets::any_near`, which the capture test reaches
through `has_escape`, and by `LegalSetIndex::any_vertex_closer`.

**Claim.** Let `A` be whether some legal-set vertex passes `length_below(v - p, d)`, and `B`
whether the exact test accepts a non-vertex candidate. The exact test's answer is
`not (A or B)`, and `any_closer` computes `A`.

**Proof.** The exact test accepts a vertex exactly when that comparison passes, and it
tests no other property of a vertex, so its answer is `not (A or B)`. `any_closer` applies
the same comparison, to the vertices in the buckets within `d(1 + 1e-9) + 1e-12` of `p`. By
[N1] a passing vertex has computed length below `d`, so its true distance is within that
reach and its bucket is read. Reading more vertices cannot add a false positive, because
each still has to pass the comparison. QED

`has_escape` reads vertices the same way, under [E7]: its comparison passes only within
`reach`, and it asks whether any candidate passes, so the order they are read in is
immaterial. The stone buckets return the same answer as the full scan for the same reason.

### E11. Validity survives a legal move

*Status: Proved.* Used by `Position::mark_valid` and `place`.

**Claim.** If a position validates and `legal_set::contains` accepts `p`, the stones with
`p` appended validate, and so does any subset of them.

**Proof.** `validate` checks the radius, and each stone and each pair of stones on their
own, so a subset of a valid list passes and only `p` needs checking. `contains` requires
`p` finite and applies the same inset expressions. For each earlier stone it requires the
computed `q = rnd(rnd(dx^2) + rnd(dy^2)) >= rnd(m^2)` with `m = 2r - e`, and `validate` tests
`rnd(sqrt(q)) < m` on the same `q`. Rounding is monotone, and `rnd(sqrt(rnd(m^2))) = m` for
binary64 without overflow or underflow, so `rnd(sqrt(q)) >= m` and no issue is raised. QED

### E13. Legal vertices of a position extended by one stone

*Status: Proved.* Used by `vertices::extend`.

**Claim.** Let `S` be a stone list and `S' = S + t`, with `t` appended last. If the
enumeration of `S` dropped no candidate as a duplicate, and no new candidate below shares a
key with a kept vertex, then the following equals the enumeration of `S'`, in order: take
`S`'s list, keep the vertices clear of `t`, and insert each admissible candidate built from
`t` at the end of its section.

**Proof.** A candidate of `S'` is built from the walls, from corners, or from one or two
stones. Its coordinates depend only on the stones that built it, so a candidate not
involving `t` has the same coordinates under `S` and `S'`, and the arithmetic is unchanged
because `t` is `second` in every pair, as it is in the full loop.

*Admission.* A candidate is admissible when it is finite, in the inset, and clear of every
stone it was not built on. Under `S'` that is the same test plus clearance from `t`, which
is the comparison `extend` applies. A candidate rejected under `S` stays rejected.

*Duplicates.* The enumeration keeps the first of any candidates sharing a key. With no drop
under `S`, every admissible candidate of `S` is in its list, so the filtered list holds
every admissible candidate of `S'` not involving `t`, with distinct keys. If no new one
shares a key with those or with another new one, nothing is dropped under `S'` either.
Otherwise `extend` declines and the full enumeration runs.

*Order.* The enumeration visits corners, then walls by stone, then pairs by `first` and
`second`. `t` has the highest index, so its wall candidates end the wall section, and each
pair `(f, t)` ends the section for `f`. QED

### E14. A clip that cuts nothing changes nothing

*Status: Proved.* Used by `clip_half_plane` and `normalize_polygon`.

**Claim.** (a) If every vertex of a polygon is on the kept side, and the polygon came from
`normalize_polygon`, and no two neighbouring vertices are within `EDGE_EPSILON`, then the
clip and the normalization after it leave the polygon unchanged. (b) A vertex with
`|cross| > c * max(L, 1) * (1 + 1e-9)`, where `L` is the sum of the absolute components of
both edges, is not removed as collinear.

**Proof.** (a) With no vertex outside there is no crossing, and each vertex is copied with
its source, so the clip's output is the polygon. Normalization first merges coincident
neighbours, of which there are none. Its collinearity pass is a deterministic function of
the polygon, and `normalize_polygon` returns only when that pass changed nothing or fewer
than three vertices remain, so it changes nothing here either. The spike case, where
removing a collinear vertex brings two vertices together with no pass to merge them, is
exactly what the coincidence test excludes. Since the polygon is unchanged, so is its
circumradius, which may therefore be kept.

(b) The test removes `b` when `|cross| <= c * max(s, 1)` with `s = |ab| + |bc|`. A length is
at most the sum of its components' magnitudes, so `s <= L` up to relative rounding of a few
`u`, far below `1e-9`. QED

### E19. A stone taken straight back leaves the position a pass would

*Status: Proved.* Used by `Position::after_placement`.

**Claim.** Let `P` be a position in play, and `p` a point `place`
accepts, whose resolution takes no enemy stone and removes exactly the stone just placed: the
no-op placement of [rule 6 of FORMAL.md](FORMAL.md). Then `place(P, p).position` equals
`pass(P).position`: the same radius, the same stones in the same order bit for bit, the same
side to move, pass count, phase and komi. So does every result computed from a
position alone, such as its analysis and legal set.

**Proof.** *Stones.* `place` appends the new stone at index `n = |P.stones|`. No enemy stone
is doomed, and `remove_settled` returns its input unchanged when nothing is doomed. The
mover's doomed set is `{n}` by hypothesis, and `remove_settled` drops doomed indexes by an
order-preserving filter, copying each kept stone. What remains is `P`'s stones in `P`'s
order, each unchanged.

*Everything else.* With no enemy stone taken and only index `n` removed, `unchanged` holds,
so `place` calls `after_placement` with `changed = false`. With that flag its body matches
`after_pass` field for field: radius and komi are copied; the pass count is
`P`'s plus one; the game is finished exactly when that count reaches 2; the side to move
stays when finished and flips otherwise; the phase is `Finished` exactly when finished. The
stones are the sequence above, which `after_pass` clones.

*Equality.* `Position`'s equality compares exactly these fields, and its three caches hold
derived data and compare equal by definition. The analysis `place` returns is
`Settlement::new(q).into_analysis(q)` on its position `q`, which is the definition of
`Analysis::new(q)`, the call `pass` makes on an equal position. QED

The `MoveResult`s still differ in what they say about the move: `place`
reports a `SelfCapture` event, one stone captured and the placed stone removed, and `pass`
reports a pass. Whatever reads those differs too: a record of the game shows the
placement, not a pass.

## Floating-point lemmas

### N1. Length comparison

*Status: Proved for `t < 2^511`.* Used by `length_below`. Outside that range the shortcut
can differ near `s = 2^1024`, which no coordinate on a unit board reaches.

**Claim.** Let `s` be the computed `dx^2 + dy^2`, and `length = rnd(sqrt(s))`. Then
`length_below(dx, dy, t)` equals `length < t`.

**Proof.** Both sides use the same `s`, so only the root and the limit can round. If `t`
is NaN or below `1e-140` the shortcut is skipped and the direct comparison runs. If `s` is
NaN both shortcut tests are false, and the direct comparison runs.

Otherwise let `L = rnd(t^2) = t^2 (1 + a)` with `|a| <= u`, which neither overflows nor
underflows in this range. Let `e = 8u`.

If `s > rnd(L(1 + e))` then `s >= t^2 (1 - u)^2 (1 + 8u) >= t^2 (1 + 5u)`, so
`sqrt(s) >= t(1 + 2.4u)` and `length >= t(1 + 2.4u)(1 - u) > t`. The direct comparison is
false, matching the early return. An infinite `s` also lands here.

If `s < rnd(L(1 - e))` then `s <= t^2 (1 + u)^2 (1 - 8u) <= t^2 (1 - 5u)`, so
`sqrt(s) <= t(1 - 2.5u)` and `length <= t(1 - 2.5u)(1 + u) < t`. The direct comparison is
true, matching the early return.

In every other case the function evaluates the direct comparison. QED

### N3. Integer order keys

*Status: Proved.* Used by `order_key`, `total_order_key` and `sort_next_prefix`.

**Claim.** The transform `b xor (asr(b, 63) lsr 1)` on a value's bits orders signed
integers exactly as `f64::total_cmp` orders values. Adding the index in the low bits gives
a strict total order on `(value, index)`. Partial sorting by repeated selection then
visits exactly the sequence a full sort gives.

**Proof.** This is the transform `total_cmp` is defined by. Keys are unique, since indices
are, so a strict total order has exactly one sorted sequence, and each selection step
places the correct block in order. A minimum over keys ignores ties only among equal
values, so the callers that depend on the first of equals keep an explicit position scan.
QED

## Open problems

### O2. Geometry against the real numbers

*Status: Open.* A1 to A21 are real-number theorems. E5 shows reuse matches the existing
floating-point program, which is a different claim from matching the mathematics. Distance
comparisons in capture are exact by construction (see the numerical policy above), but
cell polygons and legal vertices are computed in floating point with tolerances, and no
written bound relates them to the true cells and legal set. Adjacency, and so grouping, is
read from those computed cells. On positions from seeded games, a stone added beside a
group sometimes got a computed edge about `1e-6` long with one of the group's cells whose
computed area did not change at all, where in exact arithmetic a shared edge always takes
area (A20, fact 2).

To close it, state a tolerance `t` and prove every computed vertex is within `t` of a true
one, or list which decisions depend on these values and show that they are robust.

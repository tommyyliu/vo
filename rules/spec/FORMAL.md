# Voronoi Go: formal rules

This is the normative definition of the game. [`RULES.md`](RULES.md) is the same
game in plain words. Consequences of these rules, and equivalent ways to state
them, belong in [`LEMMAS.md`](LEMMAS.md), not here.

1. **Board.** The board is the closed unit square `D = [0,1] x [0,1]`. A game
   fixes a stone radius `r`, with `0 < r < 1/2`, and a komi `k`, a real number.
2. **Stones.** A stone is a center with a color, Black or White. In every
   position the centers lie in the inset square `C = [r,1-r] x [r,1-r]` and are
   at least `2r` apart. A game starts with no stones and Black to move, unless a
   diagram gives other stones and the side to move.
3. **Belonging.** `d(x)` is the distance from a point `x` of the board to the
   nearest center. A point belongs to a color when every stone at distance
   `d(x)` from it has that color. A stone's region is the set of points joined to
   its center by a path of points belonging to its color.
4. **Legal centers.** `L` is the set of points where one more stone could stand
   without breaking rule 2.
5. **Death.** A point `x` is settled when no `p` in `L` has `||x-p|| < d(x)`. A
   stone is dead when every point of its region is settled.
6. **Moves.** The players alternate. A move is a pass, or a stone of one's own
   color placed at a point of `L`. A placement then removes all of the
   opponent's dead stones at once, and after that all of the mover's stones that
   are then dead. A placement that leaves the stones as they were counts as a
   pass.
7. **End.** Two passes in a row end the game. Each color scores the area of the
   points belonging to it. Black wins if Black's score minus White's is more
   than `k`, White if it is less than `k`, and otherwise the game is a tie.

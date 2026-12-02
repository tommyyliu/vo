# Ratings: a strength surface

How Vo rates players, and why. The code is `server/src/ratings.rs` and the modules beside it;
this note is what they implement.

## The idea

A player's strength is not one number. Someone can be stronger on small boards than large, or
at fast clocks than slow, and the two can interact: strong on fast large boards, while on slow
boards gaining less from the extra time than most players do. So a player's strength is a
**smooth function over the conditions a game is played in**, with an uncertainty at every point,
and every rated game teaches it.

A player who only ever plays one kind of game simply has one rating: their games teach the
whole surface at once, nearly equally, until the results say otherwise.

## Where a game sits

A game is a point `p = (x, y)`, both continuous:

- `x = log₂(stones across / 13)`: 0 at size 13; about −0.53 at 9, +0.55 at 19.
- `y = log₁₀(seconds a move / 30)`, held to ±1.5: 0 at thirty seconds a move. A side's
  seconds a move are its base time spread over the moves it can expect, `stones² / 4`, plus
  the increment. 10+10 sits at y ≈ +0.12 on size 9, −0.09 on 13 and −0.26 on 19.

Both from the voronoi_go spike's surface. Sizes and paces are only where games happen to land;
nothing in the model is a cell.

## The model

Strength at a point is a level plus a shape:

    f(p) = level + g(p)

- **level**: the player's overall strength, as in Glicko. Starts at 1500, with a standard
  deviation of 350.
- **g**: how their strength varies from place to place, a Gaussian process with a squared-
  exponential kernel

      k(p, q) = σ² · exp(−(x_p − x_q)²/(2ℓx²) − (y_p − y_q)²/(2ℓy²))

  with σ = 100 points (how far a player's strength typically strays from their level across
  conditions), ℓx = 0.6 (a bit over the distance from size 9 to 13), and ℓy = 1.0.

Long length-scales say a player's skill at 9 and at 19 is mostly the same skill; σ says how much
it can differ.

### Weight space: no anchors

The shape is kept as weights on a fixed set of smooth functions, the method of Solin and
Särkkä (2020). On a box `[−Lx, Lx] × [−Ly, Ly]` around where games are played, the functions
are the box's sine modes:

    φ_jk(x, y) = (1/√(Lx·Ly)) · sin(πj(x + Lx)/(2Lx)) · sin(πk(y + Ly)/(2Ly))

and the kernel is approximately `Σ S(ω_jk) φ_jk(p) φ_jk(q)`, where `S` is the kernel's spectral
density at the mode's frequency `ω_jk = (πj/(2Lx), πk/(2Ly))`:

    S(ω) = σ² · 2π·ℓx·ℓy · exp(−(ℓx²ωx² + ℓy²ωy²)/2)

So a player's strength is a vector of weights `w = (level, w_11, …, w_MxMy)` with a Gaussian
belief, mean `m` and covariance `P`, and

    f(p) = h(p)·w,  h(p) = (1, φ_11(p), …, φ_MxMy(p)).

The strength at any point, the uncertainty there, and any picture of the whole surface come
from `m` and `P` alone. Nothing is stored per size or pace.

**The box and the modes.** The modes are pinned to zero at the box's edges, which drains the
variance of points near them, by about `exp(−2·margin²/ℓ²)`. So the box reaches two and a half
length-scales beyond where games are played: `Lx = 0.55 + 2.5·0.6 = 2.05` and
`Ly = 1.5 + 2.5·1.0 = 4.0`. Measured, the worst error of the truncated kernel anywhere games are
played, as a share of σ²:

| margin | 6×8 modes | 8×10 | 10×12 |
| --- | --- | --- | --- |
| 1 ℓ | 25% | 25% | 25% |
| 2 ℓ | 0.16% | 0.067% | 0.067% |
| 2.5 ℓ | 0.55% | **0.020%** | 0.001% |
| 3 ℓ | 1.8% | 0.14% | 0.006% |

A thin margin can't be fixed with more modes; a wide one needs more of them. 2.5 ℓ with 8×10
keeps the error at 0.02% of σ², about `100 × √0.0002 ≈ 1.4` points at worst: far inside any
rating's deviation. A unit test holds it under 0.1%. So `w` has `1 + 8·10 = 81` weights.

A new player's belief: `m = (1500, 0, …)`, `P = diag(350², S(ω_11), …)`.

## A game

Both players' beliefs are read at the game's point:

    r = h·m,  v = hᵀ P h   (the rating there, and its variance)

Glicko-1's update for one game against an opponent rated `r_o` with variance `v_o` gives the
rating's posterior at that point (q = ln 10 / 400, s the score: 1, ½ or 0):

    g = 1/√(1 + 3q²v_o/π²)
    E = 1/(1 + 10^(−g(r − r_o)/400))
    d² = 1/(q² g² E(1 − E))
    v' = 1/(1/v + 1/d²),   r' = r + q·v'·g·(s − E)

That posterior is lifted back to the weights as a Kalman update would, with the game as one
noisy look at `f(p)`, of variance `d²`:

    m' = m + P h · (r' − r)/v
    P' = P − (P h)(P h)ᵀ / (v + d²)

So a game moves the whole surface, most at and near its point, and narrows the uncertainty
the same way. Read at the game's point, it's exactly Glicko-1.

Both sides are updated from their beliefs before the game.

## Time away

Skill drifts while someone isn't playing, so the level's variance grows with the time since
their last rated game:

    P_level,level += c² · days,   c² = (350² − 50²)/365

That takes a settled deviation of 50 back to 350 over a year away. Only the level drifts:
the shape is a player's style, which time doesn't blur.

## Settled, and the ladder

A rating at a point is **provisional** while its deviation `√v` is above 110: shown with a
question mark, and left off the ladder. A player's rating at a place they've never played is
uncertain there, so it stays provisional until their games say enough about it, through the
kernel's reach or directly.

The ladder ranks at a point, size 13 at 10+10 by default.

## What's stored

- Each player: their belief, `{model, at, mean, covariance}`, as JSON (`player.strength`).
  `model` names this model, so a better one later is a new version, not a schema change. `at` is
  when it was last taught, for time away, in seconds since 1970. Every time in ratings is the
  database's clock, as every other time the server keeps is, so a game is rated at exactly the
  moment its `ended` says.
- Each player's rating where games are played now (sizes 9, 13 and 19 at 10+10), read off their
  belief each time it changes, with the rating's variance and the level's (`rating`). The ladder
  and profiles read these, never beliefs: a belief is 81 weights and their covariance. Time
  away only adds to the level's variance, so a rating as of now is worked out from these exactly.
  With them, when the rating stops being settled (`settled_until`), worked out in Rust as it's
  kept, so the ladder's query needs no copy of how time away unsettles a rating.
- Each rated game: both sides' rating and deviation at the game's point, before and after. It's
  what pages show; it can always be worked out again. Before is kept as the game is made, and
  again as it's rated, from where the players stand then: the same, unless one of them finished
  another rated game meanwhile. A game aborted or interrupted keeps only its before.

Ratings are derived data: the games hold the facts (who played, where, how it ended, when). A
new model, or new constants, rate everyone again by replaying every rated game in the order
they ended. The server does this as it starts, before anyone can play, when it finds a belief
kept in an older model. Old games' before and after change with a new model, so a new version should
move ratings little: ratings should stay stable.

## Which games are rated

Rated games are found online, between accounts. An account searching online chooses a rated game
or a casual one, and a search meets only one asking for the same kind, so a rated game is between
two accounts that both chose one. A guest's games are all casual: the lobby refuses a guest who
asks for a rated game (`Player::may_play_rated`), and the Play page shows them Rated disabled.

A game by link is always casual. A link is for playing a friend with as little in the way as
possible, and one where you pick your opponent is the easiest way to trade or farm results. A
rematch is rated as its game was.

Of the ways a game ends, interrupted and called-off games are never rated; passes, resignation,
time and abandonment are.

## Left for later

- Glicko-2's volatility, a per-player drift rate. Glicko-1's fixed drift is simpler, and enough
  for now; a later version can add it.
- Pictures of the surface: the API can answer at any points already.

## Checks

- The basis: the truncated kernel against the true one over the played region.
- At one point with no shape, a game is Glicko-1 exactly.
- A win raises, a loss lowers, an upset moves more; games settle a rating; time away unsettles
  it.
- Sharing: a game at 9 moves 13 more than 19.
- Bending: a player who keeps winning at 19 and losing at 9, against opponents of their own
  level, ends up stronger at 19 than at 9.

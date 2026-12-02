//! Ratings: each player's strength as a smooth surface over the conditions a game is played in,
//! board size and time a move, with an uncertainty everywhere, taught by every rated game.
//! MODEL.md beside this file is the design: read it first.
//!
//! This file is the arithmetic, with no database: a player's belief about their strength, what a
//! game does to two beliefs, and the rating a belief gives at a point. `basis` is the fixed smooth
//! functions the surface is made of; `store` keeps it all in the database.

use std::f64::consts::{LN_10, PI};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::games::Clock;

mod basis;
pub mod store;

/// The model these beliefs are kept in. A new model, or new constants, is a new version.
pub const MODEL: u32 = 1;
/// Where everyone starts.
pub const START: f64 = 1500.0;
/// How unsure a new player's level is.
const START_DEVIATION: f64 = 350.0;
/// A rating less sure than this is provisional: shown with a question mark, and off the ladder.
pub const SETTLED: f64 = 110.0;
/// How much a level's variance grows a day away: back from a deviation of 50 to 350 in a year.
const DRIFT_A_DAY: f64 = (START_DEVIATION * START_DEVIATION - 50.0 * 50.0) / 365.0;
/// Time away never leaves a level less sure than a new player's.
const MOST_LEVEL_VARIANCE: f64 = START_DEVIATION * START_DEVIATION;
const SECONDS_A_DAY: f64 = 86_400.0;
/// Glicko's scale: ratings are in points, with 400 points a factor of ten in the odds.
const Q: f64 = LN_10 / 400.0;
/// The level, then the shape's weights.
const WEIGHTS: usize = 1 + basis::SHAPE;

/// Where a game sits among the conditions games are played in: `x` for the board, `y` for the
/// time a move. See MODEL.md, "Where a game sits".
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GamePoint {
    pub x: f64,
    pub y: f64,
}

/// Size 13 is the board axis's zero; thirty seconds a move the time axis's.
const REFERENCE_STONES: f64 = 13.0;
const REFERENCE_SECONDS: f64 = 30.0;
/// The time axis is held to ±this.
const TIME_LIMIT: f64 = 1.5;

impl GamePoint {
    /// Where a game on a board this many stones across, with this clock, sits.
    pub fn of(size: i32, clock: Clock) -> Self {
        let stones = f64::from(size);
        // A side's base time spread over the moves it can expect, plus the increment.
        let moves = stones * stones / 4.0;
        let seconds = clock.base.as_secs_f64() / moves + clock.increment.as_secs_f64();
        Self {
            x: (stones / REFERENCE_STONES).log2(),
            y: (seconds / REFERENCE_SECONDS)
                .log10()
                .clamp(-TIME_LIMIT, TIME_LIMIT),
        }
    }
}

/// A rating at a point: how strong, and how sure.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Estimate {
    pub rating: f64,
    pub deviation: f64,
    /// Not yet sure enough to stand: shown with a question mark, and off the ladder.
    pub provisional: bool,
}

impl Estimate {
    fn of(rating: f64, variance: f64) -> Self {
        let deviation = variance.sqrt();
        Self {
            rating,
            deviation,
            provisional: deviation > SETTLED,
        }
    }

    /// A rating kept as it stood `days` ago, with its variance and its level's then, as of now:
    /// time away adds to the level's variance, and so to the rating's.
    pub fn as_of(rating: f64, variance: f64, level_variance: f64, days: f64) -> Self {
        Self::of(
            rating,
            variance - level_variance + level_after(level_variance, days),
        )
    }
}

/// How many days a rating kept with this variance, and its level's, stays settled, as
/// `Estimate::as_of` has it: time away adds to the level's variance until the rating is
/// provisional. None for one provisional already; infinite for one time away can't unsettle.
pub fn days_settled(variance: f64, level_variance: f64) -> Option<f64> {
    // How much more variance the rating can take and still be settled.
    let room = SETTLED * SETTLED - variance;
    if room < 0.0 {
        None
    } else if MOST_LEVEL_VARIANCE - level_variance <= room {
        Some(f64::INFINITY)
    } else {
        Some(room / DRIFT_A_DAY)
    }
}

/// One side's rating at a rated game's point: before it, and after it once it's been rated.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SideRating {
    pub before: Estimate,
    pub after: Option<Estimate>,
}

/// Both sides' ratings in a rated game.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GameRatings {
    pub black: SideRating,
    pub white: SideRating,
}

/// A level's variance `days` after it was this.
fn level_after(variance: f64, days: f64) -> f64 {
    (variance + DRIFT_A_DAY * days.max(0.0)).min(MOST_LEVEL_VARIANCE)
}

/// A moment, as ratings keep time: seconds since 1970, by the database's clock. Kept in a belief
/// as the bare number.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Moment(pub f64);

impl Moment {
    /// The days from `earlier` to this moment.
    pub fn days_since(self, earlier: Moment) -> f64 {
        (self.0 - earlier.0) / SECONDS_A_DAY
    }

    /// The moment `days` after this one.
    pub fn plus_days(self, days: f64) -> Moment {
        Moment(self.0 + days * SECONDS_A_DAY)
    }
}

/// What's believed of a player's strength: Gaussian weights on the level and the shape's modes,
/// as of a moment.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Belief {
    /// The model it's kept in.
    pub model: u32,
    /// When it was last taught: the level drifts from then.
    pub at: Moment,
    mean: Vec<f64>,
    /// Row by row, `WEIGHTS` across.
    covariance: Vec<f64>,
}

/// How a game came out for one side: 1 a win, ½ a tie, 0 a loss.
pub type Score = f64;

impl Belief {
    /// A new player's, at `now`: their level at the start, unsure; their shape flat, as unsure as
    /// anyone's is.
    pub fn new(now: Moment) -> Self {
        let mut mean = vec![0.0; WEIGHTS];
        mean[0] = START;
        let mut covariance = vec![0.0; WEIGHTS * WEIGHTS];
        let variances =
            std::iter::once(START_DEVIATION * START_DEVIATION).chain(basis::prior_variances());
        for (i, variance) in variances.enumerate() {
            covariance[i * WEIGHTS + i] = variance;
        }
        Self {
            model: MODEL,
            at: now,
            mean,
            covariance,
        }
    }

    /// The rating at `point`, as of `now`.
    pub fn estimate(&self, point: GamePoint, now: Moment) -> Estimate {
        let (rating, variance) = self.drifted(now).read(point);
        Estimate::of(rating, variance)
    }

    /// The level's variance, as of when it was last taught: what time away adds to.
    pub fn level_variance(&self) -> f64 {
        self.covariance[0]
    }

    /// As of `now`: the level less sure for the time away.
    fn drifted(&self, now: Moment) -> Self {
        let mut drifted = self.clone();
        drifted.covariance[0] = level_after(self.covariance[0], now.days_since(self.at));
        drifted.at = now;
        drifted
    }

    /// The rating at a point and its variance, `h·m` and `hᵀPh`, as of when it was last taught.
    pub fn read(&self, point: GamePoint) -> (f64, f64) {
        let h = features(point);
        let rating = dot(&h, &self.mean);
        let ph = self.times(&h);
        (rating, dot(&h, &ph))
    }

    /// `P·v`.
    fn times(&self, v: &[f64]) -> Vec<f64> {
        self.covariance
            .as_chunks::<WEIGHTS>()
            .0
            .iter()
            .map(|row| dot(row, v))
            .collect()
    }

    /// After one game at `point`, scored `score` against `opponent`, both as they stood before it.
    /// Read at the point, it's Glicko-1's update; the whole surface moves with it, most nearby.
    fn taught(&self, point: GamePoint, opponent: &Belief, score: Score) -> Self {
        let h = features(point);
        let ph = self.times(&h);
        let rating = dot(&h, &self.mean);
        let variance = dot(&h, &ph);
        let (opponent_rating, opponent_variance) = opponent.read(point);

        let g = 1.0 / (1.0 + 3.0 * Q * Q * opponent_variance / (PI * PI)).sqrt();
        let expected = 1.0 / (1.0 + 10f64.powf(-g * (rating - opponent_rating) / 400.0));
        // The game, as one look at the strength here, has this much noise.
        let noise = 1.0 / (Q * Q * g * g * expected * (1.0 - expected));
        let variance_after = 1.0 / (1.0 / variance + 1.0 / noise);
        let rating_after = rating + Q * variance_after * g * (score - expected);

        let mut taught = self.clone();
        let step = (rating_after - rating) / variance;
        for (m, p) in taught.mean.iter_mut().zip(&ph) {
            *m += p * step;
        }
        let shrink = 1.0 / (variance + noise);
        for (i, row) in taught
            .covariance
            .as_chunks_mut::<WEIGHTS>()
            .0
            .iter_mut()
            .enumerate()
        {
            for (j, cell) in row.iter_mut().enumerate() {
                *cell -= ph[i] * ph[j] * shrink;
            }
        }
        taught
    }
}

/// What a rated game at `point`, ending at `now`, does to both sides: Black's and White's beliefs
/// after it, from each as it stood, with `black` scoring `black_score`.
pub fn rate(
    black: &Belief,
    white: &Belief,
    point: GamePoint,
    black_score: Score,
    now: Moment,
) -> (Belief, Belief) {
    let (black, white) = (black.drifted(now), white.drifted(now));
    (
        black.taught(point, &white, black_score),
        white.taught(point, &black, 1.0 - black_score),
    )
}

fn features(point: GamePoint) -> Vec<f64> {
    std::iter::once(1.0).chain(basis::at(point)).collect()
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

#[cfg(test)]
mod tests {
    use std::f64::consts::{LN_10, PI};
    use std::time::Duration;

    use super::{Belief, GamePoint, Moment, START, rate};
    use crate::games::Clock;

    const NOW: Moment = Moment(1_800_000_000.0);
    const AT_9: GamePoint = GamePoint { x: -0.528, y: 0.12 };
    const AT_13: GamePoint = GamePoint { x: 0.0, y: -0.09 };
    const AT_19: GamePoint = GamePoint { x: 0.547, y: -0.26 };

    fn close(a: f64, b: f64, within: f64) -> bool {
        (a - b).abs() < within
    }

    /// Glicko-1 for one game, as Glickman writes it: the rating and deviation after it.
    fn glicko(
        rating: f64,
        deviation: f64,
        opponent: f64,
        opponent_deviation: f64,
        score: f64,
    ) -> (f64, f64) {
        let q = LN_10 / 400.0;
        let g = 1.0 / (1.0 + 3.0 * q * q * opponent_deviation.powi(2) / (PI * PI)).sqrt();
        let e = 1.0 / (1.0 + 10f64.powf(-g * (rating - opponent) / 400.0));
        let d2 = 1.0 / (q * q * g * g * e * (1.0 - e));
        let variance = 1.0 / (1.0 / deviation.powi(2) + 1.0 / d2);
        (rating + q * variance * g * (score - e), variance.sqrt())
    }

    #[test]
    fn games_sit_where_their_board_and_clock_put_them() {
        let point = |size| GamePoint::of(size, Clock::STANDARD);
        assert!(close(point(13).x, 0.0, 1e-12));
        assert!(close(point(9).x, (9.0f64 / 13.0).log2(), 1e-12));
        // 10+10 on size 13: 600 s over 42.25 moves, plus 10 s.
        assert!(close(
            point(13).y,
            ((600.0 / 42.25 + 10.0) / 30.0f64).log10(),
            1e-12
        ));
        let untimed = Clock {
            base: Duration::ZERO,
            increment: Duration::ZERO,
        };
        assert!(
            close(GamePoint::of(13, untimed).y, -1.5, 1e-12),
            "held to the axis"
        );
    }

    #[test]
    fn a_new_player_is_1500_and_unsure_everywhere() {
        let new = Belief::new(NOW);
        for point in [AT_9, AT_13, AT_19] {
            let estimate = new.estimate(point, NOW);
            assert!(close(estimate.rating, START, 1e-9));
            assert!(estimate.provisional);
            assert!(
                estimate.deviation > 350.0,
                "the level's doubt, and the shape's"
            );
        }
    }

    #[test]
    fn read_at_its_point_a_game_is_glicko_one() {
        let (black, white) = (Belief::new(NOW), Belief::new(NOW));
        let before = black.estimate(AT_13, NOW);
        let opponent = white.estimate(AT_13, NOW);
        let (after, _) = rate(&black, &white, AT_13, 1.0, NOW);
        let after = after.estimate(AT_13, NOW);
        let (rating, deviation) = glicko(
            before.rating,
            before.deviation,
            opponent.rating,
            opponent.deviation,
            1.0,
        );
        assert!(
            close(after.rating, rating, 1e-6),
            "{} vs {rating}",
            after.rating
        );
        assert!(close(after.deviation, deviation, 1e-6));
    }

    #[test]
    fn a_win_raises_a_loss_lowers_and_an_upset_moves_more() {
        let new = Belief::new(NOW);
        let (winner, loser) = rate(&new, &new, AT_13, 1.0, NOW);
        assert!(winner.estimate(AT_13, NOW).rating > START);
        assert!(loser.estimate(AT_13, NOW).rating < START);

        // A strong player, made by winning a few games.
        let mut strong = new.clone();
        for _ in 0..5 {
            strong = rate(&strong, &new, AT_13, 1.0, NOW).0;
        }
        let (upset, _) = rate(&new, &strong, AT_13, 1.0, NOW);
        let (expected, _) = rate(&strong, &new, AT_13, 1.0, NOW);
        let gain = |after: &Belief, before: &Belief| {
            after.estimate(AT_13, NOW).rating - before.estimate(AT_13, NOW).rating
        };
        assert!(gain(&upset, &new) > gain(&expected, &strong));
    }

    #[test]
    fn games_settle_a_rating_and_time_away_unsettles_it() {
        let opponent = Belief::new(NOW);
        let mut player = Belief::new(NOW);
        for game in 0..30 {
            player = rate(
                &player,
                &opponent,
                AT_13,
                if game % 2 == 0 { 1.0 } else { 0.0 },
                NOW,
            )
            .0;
        }
        assert!(!player.estimate(AT_13, NOW).provisional);
        let a_year_on = NOW.plus_days(365.0);
        assert!(player.estimate(AT_13, a_year_on).provisional);
    }

    #[test]
    fn a_game_moves_nearby_conditions_more_than_far_ones() {
        let new = Belief::new(NOW);
        let (after, _) = rate(&new, &new, AT_9, 1.0, NOW);
        let rise = |point| after.estimate(point, NOW).rating - START;
        assert!(rise(AT_9) > rise(AT_13) && rise(AT_13) > rise(AT_19) && rise(AT_19) > 0.0);
    }

    #[test]
    fn a_player_who_wins_big_boards_and_loses_small_ones_bends() {
        let even = Belief::new(NOW);
        let mut player = Belief::new(NOW);
        for _ in 0..40 {
            player = rate(&player, &even, AT_19, 1.0, NOW).0;
            player = rate(&player, &even, AT_9, 0.0, NOW).0;
        }
        let at = |point| player.estimate(point, NOW).rating;
        assert!(
            at(AT_19) > at(AT_13) && at(AT_13) > at(AT_9),
            "{} {} {}",
            at(AT_9),
            at(AT_13),
            at(AT_19)
        );
        assert!(at(AT_19) - at(AT_9) > 100.0);
    }

    #[test]
    fn a_rating_is_settled_for_as_long_as_it_says() {
        let settled = super::SETTLED * super::SETTLED;
        let provisional = |variance, level_variance, days| {
            super::Estimate::as_of(START, variance, level_variance, days).provisional
        };
        for (variance, level_variance) in [
            (0.6 * settled, 0.2 * settled),
            (0.99 * settled, 0.5 * settled),
        ] {
            let days = super::days_settled(variance, level_variance).unwrap();
            assert!(days.is_finite());
            assert!(!provisional(variance, level_variance, days * 0.999));
            assert!(provisional(variance, level_variance, days * 1.001));
        }
        assert_eq!(super::days_settled(1.01 * settled, 0.5 * settled), None);
    }

    #[test]
    fn a_rating_kept_then_is_as_unsure_now_as_its_belief() {
        let opponent = Belief::new(NOW);
        let mut player = Belief::new(NOW);
        for game in 0..10 {
            player = rate(&player, &opponent, AT_13, f64::from(game % 2), NOW).0;
        }
        let (rating, variance) = player.read(AT_13);
        for days in [0.0, 30.0, 400.0] {
            let later = NOW.plus_days(days);
            let kept = super::Estimate::as_of(rating, variance, player.level_variance(), days);
            let believed = player.estimate(AT_13, later);
            assert!(
                close(kept.deviation, believed.deviation, 1e-9)
                    && kept.provisional == believed.provisional
            );
        }
    }
}

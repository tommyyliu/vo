//! The fixed smooth functions a player's strength surface is built from: the sine modes of a box
//! around where games are played, each weighted by the kernel's spectral density at its
//! frequency (Solin and Särkkä, 2020). See MODEL.md, "Weight space: no anchors".

use std::f64::consts::PI;

use super::GamePoint;

/// How far a player's strength typically strays from their level across conditions, in points.
pub const SIGMA: f64 = 100.0;
/// How far apart in board size, as `x`, two games are before they're mostly different skills.
const LENGTH_X: f64 = 0.6;
/// How far apart in time a move, as `y`, likewise.
const LENGTH_Y: f64 = 1.0;
/// The box's half-widths: where games are played (|x| ≤ 0.55, |y| ≤ 1.5), and two and a half
/// length-scales more. The modes are pinned to zero at the box's edges, which drains a point's
/// variance by about exp(−2·margin²/ℓ²): 13% at one length-scale, 0.4% at two and a half.
const HALF_X: f64 = 0.55 + 2.5 * LENGTH_X;
const HALF_Y: f64 = 1.5 + 2.5 * LENGTH_Y;
/// Modes across and down: enough that the kernel's tail beyond them is too small to matter. The
/// test below measures the two together.
const MODES_X: usize = 8;
const MODES_Y: usize = 10;
/// The shape's weights: one per mode.
pub const SHAPE: usize = MODES_X * MODES_Y;

/// The modes, each with its frequency on both axes, in the order the weights keep them.
fn modes() -> impl Iterator<Item = (f64, f64)> {
    (1..=MODES_X).flat_map(|j| {
        (1..=MODES_Y).map(move |k| {
            (
                PI * j as f64 / (2.0 * HALF_X),
                PI * k as f64 / (2.0 * HALF_Y),
            )
        })
    })
}

/// Each mode's value at a point, in the weights' order.
pub fn at(point: GamePoint) -> impl Iterator<Item = f64> {
    let scale = 1.0 / (HALF_X * HALF_Y).sqrt();
    modes().map(move |(wx, wy)| {
        scale * (wx * (point.x + HALF_X)).sin() * (wy * (point.y + HALF_Y)).sin()
    })
}

/// Each mode's prior variance: the kernel's spectral density at its frequency.
pub fn prior_variances() -> impl Iterator<Item = f64> {
    modes().map(|(wx, wy)| {
        SIGMA
            * SIGMA
            * 2.0
            * PI
            * LENGTH_X
            * LENGTH_Y
            * (-(LENGTH_X * LENGTH_X * wx * wx + LENGTH_Y * LENGTH_Y * wy * wy) / 2.0).exp()
    })
}

#[cfg(test)]
mod tests {
    use super::{LENGTH_X, LENGTH_Y, SIGMA, at, prior_variances};
    use crate::ratings::GamePoint;

    /// The kernel the modes stand for.
    fn kernel(p: GamePoint, q: GamePoint) -> f64 {
        let dx = p.x - q.x;
        let dy = p.y - q.y;
        SIGMA
            * SIGMA
            * (-dx * dx / (2.0 * LENGTH_X * LENGTH_X) - dy * dy / (2.0 * LENGTH_Y * LENGTH_Y)).exp()
    }

    /// The kernel as the modes have it.
    fn approximated(p: GamePoint, q: GamePoint) -> f64 {
        at(p)
            .zip(at(q))
            .zip(prior_variances())
            .map(|((a, b), s)| s * a * b)
            .sum()
    }

    #[test]
    fn the_modes_stand_for_the_kernel_wherever_games_are_played() {
        // A grid over the played region: sizes 9 to 19, and the whole range of times.
        let grid: Vec<GamePoint> = (0..=8)
            .flat_map(|i| {
                (0..=8).map(move |j| GamePoint {
                    x: -0.55 + 1.1 * f64::from(i) / 8.0,
                    y: -1.5 + 3.0 * f64::from(j) / 8.0,
                })
            })
            .collect();
        let worst = grid
            .iter()
            .flat_map(|&p| {
                grid.iter()
                    .map(move |&q| (approximated(p, q) - kernel(p, q)).abs())
            })
            .fold(0.0, f64::max);
        assert!(
            worst < 1e-3 * SIGMA * SIGMA,
            "off by {worst:.2}, {:.4}% of σ²",
            100.0 * worst / (SIGMA * SIGMA)
        );
    }
}

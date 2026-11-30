use crate::{Point, Position, numeric};

use super::buckets::StoneBuckets;
use super::vertices::VertexBuckets;
use super::{LegalSetIndex, contains_with, vertices};

/// Relative slack on the annulus test. Far above rounding, which is near 1e-16 on
/// a unit board, and it only widens the set of stones that take the exact path.
const ANNULUS_SLACK: f64 = 1.0e-12;

/// Whether a candidate is legal and accepted, in the order the caller can afford.
#[inline]
// Same tests, different cost: the order is the point.
#[allow(clippy::if_same_then_else)]
fn admit<const VISIT_FIRST: bool>(
    position: &Position,
    buckets: Option<&StoneBuckets>,
    candidate: Point,
    visit: &mut impl FnMut(Point) -> bool,
) -> bool {
    if VISIT_FIRST {
        visit(candidate) && contains_with(position, buckets, candidate.x, candidate.y)
    } else {
        contains_with(position, buckets, candidate.x, candidate.y) && visit(candidate)
    }
}

/// Offers `visit` the legal candidates for `point` -- the point itself, the point
/// one diameter from each stone along the ray to it, the nearest point on each
/// side of the inset, and the legal-set vertices -- until it accepts one, skipping
/// stones whose candidate cannot land within `threshold` of `point`.
///
/// A stone contributes the point one diameter from it along the ray to the
/// query, so that candidate sits `|radial - diameter|` from the query. A stone
/// outside the annulus `|radial - diameter| < threshold` therefore cannot produce
/// anything within `threshold`, and skipping it also skips the O(stones) legality
/// check that would have screened it -- which is what makes the whole call
/// quadratic. The test is on squares, so most stones never pay for a root.
///
/// Proof: [E7].
///
/// Only sound for a caller asking whether *anything* is within `threshold`; with
/// `None`, nothing is skipped.
///
/// With `VISIT_FIRST`, `visit` runs before the legality test. Only for a `visit`
/// that is a pure predicate: it then sees illegal candidates too, so one that
/// records what it was shown would keep a candidate that goes on to fail.
fn visit_candidates_within<const VISIT_FIRST: bool>(
    position: &Position,
    point: Point,
    threshold: Option<f64>,
    known_vertices: Option<&[Point]>,
    buckets: Option<&StoneBuckets>,
    vertex_buckets: Option<&VertexBuckets>,
    visit: &mut impl FnMut(Point) -> bool,
) -> bool {
    if admit::<VISIT_FIRST>(position, buckets, point, visit) {
        return true;
    }
    let radius = position.radius();
    let diameter = 2.0 * radius;

    let stone_reach = threshold.map(|t| t + diameter);
    // Squared bounds of the annulus, each loosened so rounding can only let a
    // stone through to the exact arithmetic below, never skip one it would keep.
    let (inner_square, outer_square) = threshold.map_or((-1.0, f64::INFINITY), |t| {
        let inner = (diameter - t).max(0.0) * (1.0 - ANNULUS_SLACK);
        let outer = (diameter + t) * (1.0 + ANNULUS_SLACK);
        (inner * inner, outer * outer)
    });
    let mut visit_stone = |stone: &crate::Stone| {
        let dx = point.x - stone.x;
        let dy = point.y - stone.y;
        let square = dx * dx + dy * dy;
        if square >= outer_square || (square <= inner_square && inner_square > 0.0) {
            return false;
        }
        let radial_distance = numeric::length(dx, dy);
        if let Some(reach) = stone_reach
            && radial_distance >= reach
        {
            return false;
        }
        let directions: &[(f64, f64)] = if radial_distance < numeric::EDGE_EPSILON {
            &[(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)]
        } else {
            &[(dx / radial_distance, dy / radial_distance)]
        };
        for &(ux, uy) in directions {
            let candidate = Point::new(stone.x + diameter * ux, stone.y + diameter * uy);
            if admit::<VISIT_FIRST>(position, buckets, candidate, &mut *visit) {
                return true;
            }
        }
        false
    };
    // Threshold queries need only stones whose radial projection can reach
    // the query disk. The retained index already has the spatial buckets;
    // use them for this enumeration as well as for candidate clearance.
    // Keep the same distance/projection arithmetic and final reach test.
    let found = match (buckets, stone_reach) {
        (Some(buckets), Some(reach))
            if reach.is_finite() && reach > 0.0 && point.x.is_finite() && point.y.is_finite() =>
        {
            buckets.visit_near(position, point, reach, &mut visit_stone)
        }
        _ => position.stones().iter().any(&mut visit_stone),
    };
    if found {
        return true;
    }

    for candidate in [
        Point::new(radius, point.y),
        Point::new(1.0 - radius, point.y),
        Point::new(point.x, radius),
        Point::new(point.x, 1.0 - radius),
    ] {
        if admit::<VISIT_FIRST>(position, buckets, candidate, visit) {
            return true;
        }
    }

    if let (Some(grid), Some(reach)) = (vertex_buckets, threshold)
        && reach.is_finite()
        && point.x.is_finite()
        && point.y.is_finite()
    {
        return grid.any_near(point, reach, visit);
    }
    let owned_vertices;
    let candidates = if let Some(known) = known_vertices {
        known
    } else {
        owned_vertices = vertices(position);
        &owned_vertices
    };
    for &candidate in candidates {
        if visit(candidate) {
            return true;
        }
    }
    false
}

/// Whether some legal point lies strictly nearer `vertex` than `stone` does.
///
/// A candidate can only win by sitting strictly nearer `vertex` than `stone`
/// does, so nothing beyond that distance ever qualifies, and the thresholded walk
/// reads only the stones and vertices that can land inside it. Only existence is
/// asked, so the buckets' visiting order cannot change the answer.
///
/// The bound is the exact predicate, not the locality theorem: a stone
/// contributes the point one diameter along the ray to the query, so a stone
/// outside that annulus cannot land within `reach`. `SNAP_MARGIN` keeps the
/// geometric cut strictly looser than the interval-arithmetic comparison below,
/// so the two cannot disagree about a boundary case.
#[must_use]
pub(crate) fn has_escape(
    position: &Position,
    vertex: Point,
    stone: Point,
    index: &LegalSetIndex,
) -> bool {
    let reach = numeric::length(vertex.x - stone.x, vertex.y - stone.y) + numeric::SNAP_MARGIN;
    visit_candidates_within::<false>(
        position,
        vertex,
        Some(reach),
        Some(&index.vertices),
        index.buckets.as_ref(),
        Some(&index.vertex_buckets),
        &mut |candidate| numeric::strictly_closer(vertex, candidate, stone).is_strictly_less,
    )
}

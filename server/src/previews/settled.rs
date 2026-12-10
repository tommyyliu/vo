//! The settled shape, for drawing: where no stone can ever take land from its owner. The same
//! loops the browser draws, from client/src/lib/board/settled.ts, which this follows step for step;
//! see there, and rules/spec/LEMMAS.md A15-A17, for why it works.
//!
//! Presentation only, as there: what's captured is the rules' verdict.

use std::f64::consts::PI;

use rules::Position;

/// Chord deviation in board units: a quarter pixel on a 720 px board.
const TOLERANCE: f64 = 3.5e-4;
const BASE_RAYS: usize = 16;
const MAX_DEPTH: u32 = 9;
/// Keeps an unbounded direction outside the board.
const EXIT_MARGIN: f64 = 0.02;
const EDGE_EPSILON: f64 = 1e-10;
const COORDINATE_EPSILON: f64 = 1e-7;
/// How much of each blocked arc is trimmed, in radians, so any doubt keeps a stone in the search.
const MARGIN: f64 = 1e-7;

/// A closed loop of points, its last edge back to its first implied.
pub type Loop = Vec<(f64, f64)>;

/// Closed loops whose union (nonzero fill) is the settled region. `legal_set_empty` must come from
/// the rules: when no stone fits anywhere, every point is settled.
pub fn settled_loops(
    position: &Position,
    legal_vertices: &[rules::Point],
    legal_set_empty: bool,
) -> Vec<Loop> {
    let stones = position.stones();
    let count = stones.len();
    if count == 0 {
        return Vec::new();
    }
    if legal_set_empty {
        let (lo, hi) = (-EXIT_MARGIN, 1.0 + EXIT_MARGIN);
        return vec![vec![(lo, lo), (hi, lo), (hi, hi), (lo, hi)]];
    }
    let r = position.radius();
    let search = Search {
        r,
        diameter: 2.0 * r,
        stones: stones.iter().map(|s| (s.x, s.y)).collect(),
        open: open_stones(position),
        vertices: legal_vertices.iter().map(|p| (p.x, p.y)).collect(),
        fits: Fits::new(position),
    };

    let mut loops = Vec::with_capacity(count);
    for own in 0..count {
        let origin = search.stones[own];
        let distance = |(x, y): (f64, f64)| (x - origin.0).hypot(y - origin.1);
        let mut stone_order: Vec<(usize, f64)> = search
            .open
            .iter()
            .map(|&a| {
                let d = distance(search.stones[a]);
                (a, (d - search.diameter).max(0.0) / 2.0)
            })
            .collect();
        stone_order.sort_by(|a, b| a.1.total_cmp(&b.1));
        let mut vertex_order: Vec<((f64, f64), f64)> = search
            .vertices
            .iter()
            .map(|&v| (v, distance(v) / 2.0))
            .collect();
        vertex_order.sort_by(|a, b| a.1.total_cmp(&b.1));
        let ray = Ray {
            search: &search,
            origin,
            stone_order,
            vertex_order,
        };

        let mut angles = [0.0; BASE_RAYS + 1];
        let mut radii = [0.0; BASE_RAYS + 1];
        for k in 0..=BASE_RAYS {
            angles[k] = 2.0 * PI * k as f64 / BASE_RAYS as f64;
            radii[k] = ray.radius(angles[k]);
        }
        let mut shape = vec![ray.point(radii[0], angles[0])];
        for k in 0..BASE_RAYS {
            ray.flatten(
                &mut shape,
                (angles[k], radii[k]),
                (angles[k + 1], radii[k + 1]),
                0,
            );
        }
        shape.pop(); // the closing point repeats the first
        loops.push(shape);
    }
    loops
}

/// What every stone's search shares.
struct Search {
    r: f64,
    diameter: f64,
    stones: Vec<(f64, f64)>,
    open: Vec<usize>,
    vertices: Vec<(f64, f64)>,
    fits: Fits,
}

/// The search from one stone: its candidates, nearest first, with the least radius each can give.
struct Ray<'a> {
    search: &'a Search,
    origin: (f64, f64),
    stone_order: Vec<(usize, f64)>,
    vertex_order: Vec<((f64, f64), f64)>,
}

impl Ray<'_> {
    fn point(&self, t: f64, angle: f64) -> (f64, f64) {
        (
            self.origin.0 + t * angle.cos(),
            self.origin.1 + t * angle.sin(),
        )
    }

    /// A16: a convex board is left once, so truncating here loses nothing inside it.
    fn exit_distance(&self, ux: f64, uy: f64) -> f64 {
        let (ox, oy) = self.origin;
        let mut t = f64::INFINITY;
        if ux > 0.0 {
            t = t.min((1.0 - ox) / ux);
        } else if ux < 0.0 {
            t = t.min(-ox / ux);
        }
        if uy > 0.0 {
            t = t.min((1.0 - oy) / uy);
        } else if uy < 0.0 {
            t = t.min(-oy / uy);
        }
        t + EXIT_MARGIN
    }

    /// How far the settled shape reaches from the stone in the direction `angle` (A17).
    fn radius(&self, angle: f64) -> f64 {
        let (ux, uy) = (angle.cos(), angle.sin());
        let s = self.search;
        let (ox, oy) = self.origin;
        let diameter = s.diameter;
        let mut best = self.exit_distance(ux, uy);

        for &(a, floor) in &self.stone_order {
            if floor >= best {
                break;
            }
            let (ax, ay) = s.stones[a];
            let (wx, wy) = (ox - ax, oy - ay);
            let along = ux * wx + uy * wy;
            let numerator = diameter * diameter - (wx * wx + wy * wy);
            for branch in [along + diameter, along - diameter] {
                let denominator = 2.0 * branch;
                if denominator == 0.0 {
                    continue;
                }
                let t = numerator / denominator;
                if t.is_nan() || t <= 0.0 || t >= best {
                    continue;
                }
                let (px, py) = (ox + t * ux - ax, oy + t * uy - ay);
                let span = px.hypot(py);
                if span < EDGE_EPSILON || ((span - diameter).abs() - t).abs() > EDGE_EPSILON {
                    continue;
                }
                if !s
                    .fits
                    .fits(ax + diameter * px / span, ay + diameter * py / span)
                {
                    continue;
                }
                best = t;
            }
        }

        for side in 0..4 {
            let vertical = side < 2;
            let line = if side % 2 == 1 { 1.0 - s.r } else { s.r };
            let component = if vertical { ux } else { uy };
            let offset = line - if vertical { ox } else { oy };
            for denominator in [component + 1.0, component - 1.0] {
                if denominator == 0.0 {
                    continue;
                }
                let t = offset / denominator;
                if t.is_nan() || t <= 0.0 || t >= best {
                    continue;
                }
                let (rx, ry) = (ox + t * ux, oy + t * uy);
                let (fx, fy) = if vertical { (line, ry) } else { (rx, line) };
                if ((fx - rx).hypot(fy - ry) - t).abs() > EDGE_EPSILON || !s.fits.fits(fx, fy) {
                    continue;
                }
                best = t;
            }
        }

        for &((vx, vy), floor) in &self.vertex_order {
            if floor >= best {
                break;
            }
            let (gx, gy) = (vx - ox, vy - oy);
            let along = ux * gx + uy * gy;
            if along.is_nan() || along <= 0.0 {
                continue;
            }
            best = best.min((gx * gx + gy * gy) / (2.0 * along));
        }
        best
    }

    /// Subdivides until the chord sits within tolerance of the true curve, so points concentrate
    /// where the boundary bends or runs off the board.
    fn flatten(&self, shape: &mut Loop, a: (f64, f64), b: (f64, f64), depth: u32) {
        let middle = 0.5 * (a.0 + b.0);
        let t_middle = self.radius(middle);
        let (pa, pb, pm) = (
            self.point(a.1, a.0),
            self.point(b.1, b.0),
            self.point(t_middle, middle),
        );
        let deviation = (pm.0 - 0.5 * (pa.0 + pb.0)).hypot(pm.1 - 0.5 * (pa.1 + pb.1));
        if depth >= MAX_DEPTH || deviation <= TOLERANCE {
            shape.push(pm);
            shape.push(pb);
            return;
        }
        self.flatten(shape, a, (middle, t_middle), depth + 1);
        self.flatten(shape, (middle, t_middle), b, depth + 1);
    }
}

/// Whether a stone centre fits at a point: inside the inset square and clear of every stone. The
/// stones are bucketed on a grid one diameter wide, so only those nearby are looked at.
struct Fits {
    r: f64,
    size: f64,
    cells: usize,
    buckets: Vec<Vec<(f64, f64)>>,
}

impl Fits {
    fn new(position: &Position) -> Self {
        let r = position.radius();
        let size = 2.0 * r;
        let cells = ((1.0 / size).ceil() as usize).max(1);
        let mut fits = Fits {
            r,
            size,
            cells,
            buckets: vec![Vec::new(); cells * cells],
        };
        for stone in position.stones() {
            let at = fits.cell_of(stone.y) * cells + fits.cell_of(stone.x);
            fits.buckets[at].push((stone.x, stone.y));
        }
        fits
    }

    fn cell_of(&self, v: f64) -> usize {
        ((v / self.size).floor().max(0.0) as usize).min(self.cells - 1)
    }

    fn fits(&self, x: f64, y: f64) -> bool {
        let (lo, hi) = (
            self.r - COORDINATE_EPSILON,
            1.0 - self.r + COORDINATE_EPSILON,
        );
        if x < lo || x > hi || y < lo || y > hi {
            return false;
        }
        let minimum = 2.0 * self.r - COORDINATE_EPSILON;
        let (cx, cy) = (self.cell_of(x), self.cell_of(y));
        for gy in cy.saturating_sub(1)..=(cy + 1).min(self.cells - 1) {
            for gx in cx.saturating_sub(1)..=(cx + 1).min(self.cells - 1) {
                for &(sx, sy) in &self.buckets[gy * self.cells + gx] {
                    let (dx, dy) = (x - sx, y - sy);
                    if dx * dx + dy * dy < minimum * minimum {
                        return false;
                    }
                }
            }
        }
        true
    }
}

/// The stones whose ring of radius 2r still has a spot where a stone fits: a stone whose ring is
/// blocked all the way round never lowers a radius, so it's left out of the search. A ring is only
/// called blocked when the blocked arcs, each trimmed by `MARGIN`, still cover it.
fn open_stones(position: &Position) -> Vec<usize> {
    let r = position.radius();
    let stones = position.stones();
    let ring = 2.0 * r;
    let minimum = 2.0 * r - COORDINATE_EPSILON;
    let mut open = Vec::new();
    for (a, stone) in stones.iter().enumerate() {
        let (ax, ay) = (stone.x, stone.y);
        let mut arcs: Vec<(f64, f64)> = Vec::new();
        // Adds the arc where cos(theta - centre) > c, trimmed; false when it's the whole ring.
        let mut block = |centre: f64, c: f64| -> bool {
            if c >= 1.0 {
                return true;
            }
            if c <= -1.0 {
                return false;
            }
            let half = c.acos() - MARGIN;
            if half > 0.0 {
                arcs.push((centre - half, centre + half));
            }
            true
        };
        let mut whole = !block(PI, -(r - COORDINATE_EPSILON - ax) / ring)
            || !block(0.0, (1.0 - r + COORDINATE_EPSILON - ax) / ring)
            || !block(1.5 * PI, -(r - COORDINATE_EPSILON - ay) / ring)
            || !block(0.5 * PI, (1.0 - r + COORDINATE_EPSILON - ay) / ring);
        for (b, other) in stones.iter().enumerate() {
            if whole {
                break;
            }
            if b == a {
                continue;
            }
            let (dx, dy) = (other.x - ax, other.y - ay);
            let d = dx.hypot(dy);
            if d >= ring + minimum || d == 0.0 {
                continue;
            }
            whole = !block(
                dy.atan2(dx),
                (ring * ring + d * d - minimum * minimum) / (2.0 * ring * d),
            );
        }
        if !whole && !covered(&arcs) {
            open.push(a);
        }
    }
    open
}

/// Whether arcs, each shorter than a full turn, cover the whole circle.
fn covered(arcs: &[(f64, f64)]) -> bool {
    if arcs.is_empty() {
        return false;
    }
    let turn = 2.0 * PI;
    let mut spans = Vec::with_capacity(arcs.len() * 2);
    for &(lo, hi) in arcs {
        let start = lo.rem_euclid(turn);
        let end = start + (hi - lo);
        spans.push((start, end.min(turn)));
        if end > turn {
            spans.push((0.0, end - turn));
        }
    }
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut reach: f64 = 0.0;
    for (lo, hi) in spans {
        if lo > reach {
            return false;
        }
        reach = reach.max(hi);
    }
    reach >= turn
}

//! A board drawn to a PNG, as the site draws it in its light look (client/src/lib/board/paint.ts
//! and looks.ts, "Slate and sand"): each side's land in two tones, open and settled, the front
//! where the two sides' land meets, the stones, and the last move ringed.

use rules::{Analysis, Color, EdgeSource, Position};
use tiny_skia::{
    Color as Rgba, FillRule, LineCap, LineJoin, Mask, Paint, Path, PathBuilder, Pixmap, Rect,
    Stroke, Transform,
};

use super::settled::{Loop, settled_loops};

/// The image's width and height, in pixels. Square, as the board is.
pub const IMAGE_PX: u32 = 1200;
/// The page colour around the board, in pixels.
const MARGIN_PX: u32 = 48;

/// One side's colours.
struct Side {
    stone: Rgba,
    rim: Rgba,
    open: Rgba,
    settled: Rgba,
    mark: Rgba,
}

/// "Slate and sand", the site's light look, from looks.ts.
struct Look {
    page: Rgba,
    board: Rgba,
    front: Rgba,
    front_width: f32,
    rim_width: f32,
    black: Side,
    white: Side,
}

fn rgb(hex: u32) -> Rgba {
    let [_, r, g, b] = hex.to_be_bytes();
    Rgba::from_rgba8(r, g, b, 255)
}

fn slate() -> Look {
    let rim = Rgba::from_rgba8(20, 22, 28, 179);
    Look {
        page: rgb(0xf5f5f2),
        board: rgb(0xe8e7e2),
        front: rgb(0xf5f5f2),
        front_width: 5.0,
        rim_width: 1.5,
        black: Side {
            stone: rgb(0x1f232a),
            rim,
            open: rgb(0xc6d6ee),
            settled: rgb(0x7c97c6),
            mark: rgb(0xf5f5f2),
        },
        white: Side {
            stone: rgb(0xfffdf8),
            rim,
            open: rgb(0xf6dfbf),
            settled: rgb(0xdba768),
            mark: rgb(0x1d2430),
        },
    }
}

impl Look {
    fn side(&self, color: Color) -> &Side {
        match color {
            Color::Black => &self.black,
            Color::White => &self.white,
        }
    }
}

/// The stone radius, in pixels, at which a look's widths are drawn as given (paint.ts).
const REFERENCE_RADIUS_PX: f64 = 40.0;
/// The least a width shrinks to on small stones, as a share of the width given.
const SMALLEST: f64 = 0.4;

/// Board units per width-pixel, as paint.ts's `unit`: widths scale with the stones.
fn unit(px: f64, radius: f64) -> f64 {
    (radius * px / REFERENCE_RADIUS_PX).clamp(SMALLEST, 1.0) / px
}

/// `position` drawn, with the stone at `last` ringed if it's still on the board, as a PNG.
pub fn png(position: &Position, last: Option<(f64, f64)>) -> Vec<u8> {
    let look = slate();
    let mut pixmap = Pixmap::new(IMAGE_PX, IMAGE_PX).expect("a size above zero");
    pixmap.fill(look.page);
    let board_px = f64::from(IMAGE_PX - 2 * MARGIN_PX);
    let margin = MARGIN_PX as f32;
    // Board units, 0 to 1, to pixels.
    let to_px = Transform::from_row(board_px as f32, 0.0, 0.0, board_px as f32, margin, margin);
    let r = position.radius();
    let u = unit(board_px, r);
    let analysis = Analysis::new(position);
    let stones = position.stones();
    let cells = &analysis.geometry.cells;

    // The board, and each side's land: open, then settled clipped to that side's cells.
    let board = PathBuilder::from_rect(Rect::from_ltrb(0.0, 0.0, 1.0, 1.0).expect("a square"));
    pixmap.fill_path(&board, &solid(look.board), FillRule::Winding, to_px, None);
    let legal_set_empty = !rules::nearest_legal_placement_with(
        position,
        rules::Point::new(0.5, 0.5),
        Some(&analysis.legal_vertices),
    )
    .legal;
    let settled = closed_path(&settled_loops(
        position,
        &analysis.legal_vertices,
        legal_set_empty,
    ));
    for color in [Color::Black, Color::White] {
        let land: Vec<Loop> = cells
            .iter()
            .zip(stones)
            .filter(|(_, stone)| stone.color == color)
            .map(|(cell, _)| cell.polygon.iter().map(|p| (p.x, p.y)).collect())
            .collect();
        let Some(land) = closed_path(&land) else {
            continue;
        };
        let side = look.side(color);
        pixmap.fill_path(&land, &solid(side.open), FillRule::Winding, to_px, None);
        if let Some(settled) = &settled {
            let mut mask = Mask::new(IMAGE_PX, IMAGE_PX).expect("a size above zero");
            mask.fill_path(&land, FillRule::Winding, true, to_px);
            pixmap.fill_path(
                settled,
                &solid(side.settled),
                FillRule::Winding,
                to_px,
                Some(&mask),
            );
        }
    }

    // The front: edges between cells of different colours, joined into lines, bends rounded.
    let mut segments = Vec::new();
    for (i, cell) in cells.iter().enumerate() {
        for edge in &cell.edges {
            let Some(EdgeSource::Bisector { other: j, .. }) = edge.source else {
                continue;
            };
            if j > i && stones[i].color != stones[j].color {
                segments.push(((edge.start.x, edge.start.y), (edge.end.x, edge.end.y)));
            }
        }
    }
    let front_width = f64::from(look.front_width) * u;
    if let Some(front) = front_path(&join_segments(segments), front_width) {
        let stroke = Stroke {
            width: front_width as f32,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            ..Stroke::default()
        };
        pixmap.stroke_path(&front, &solid(look.front), &stroke, to_px, None);
    }

    // The stones, each rim inside its edge, so a stone covers exactly its disc.
    let rim = f64::from(look.rim_width) * u;
    for stone in stones {
        let side = look.side(stone.color);
        let Some(disc) =
            PathBuilder::from_circle(stone.x as f32, stone.y as f32, (r - rim / 2.0) as f32)
        else {
            continue;
        };
        pixmap.fill_path(&disc, &solid(side.stone), FillRule::Winding, to_px, None);
        let stroke = Stroke {
            width: rim as f32,
            ..Stroke::default()
        };
        pixmap.stroke_path(&disc, &solid(side.rim), &stroke, to_px, None);
    }

    // The last move, ringed in its side's mark colour.
    let played = last.and_then(|(x, y)| stones.iter().find(|s| s.x == x && s.y == y));
    if let Some(stone) = played
        && let Some(ring) =
            PathBuilder::from_circle(stone.x as f32, stone.y as f32, (0.55 * r) as f32)
    {
        let stroke = Stroke {
            width: (2.0 * u) as f32,
            ..Stroke::default()
        };
        let mark = look.side(stone.color).mark;
        pixmap.stroke_path(&ring, &solid(mark), &stroke, to_px, None);
    }

    pixmap.encode_png().expect("a pixmap encodes")
}

fn solid(color: Rgba) -> Paint<'static> {
    let mut paint = Paint::default();
    paint.set_color(color);
    paint.anti_alias = true;
    paint
}

/// Loops as one path, each closed; None when there are none.
fn closed_path(loops: &[Loop]) -> Option<Path> {
    let mut path = PathBuilder::new();
    for shape in loops {
        let Some((&(x, y), rest)) = shape.split_first() else {
            continue;
        };
        path.move_to(x as f32, y as f32);
        for &(x, y) in rest {
            path.line_to(x as f32, y as f32);
        }
        path.close();
    }
    path.finish()
}

type Point = (f64, f64);

/// Chains segments that share an end into polylines, so a stroke runs on across corners
/// (model.ts's `joinSegments`).
fn join_segments(segments: Vec<(Point, Point)>) -> Vec<Vec<Point>> {
    const JOIN_TOLERANCE: f64 = 1e-9;
    let same = |a: Point, b: Point| {
        (a.0 - b.0).abs() <= JOIN_TOLERANCE && (a.1 - b.1).abs() <= JOIN_TOLERANCE
    };
    let mut pending = segments;
    let mut lines = Vec::new();
    while let Some((a, b)) = pending.pop() {
        let mut line = std::collections::VecDeque::from([a, b]);
        let mut grew = true;
        while grew {
            grew = false;
            for k in 0..pending.len() {
                let (a, b) = pending[k];
                let (head, tail) = (line[0], line[line.len() - 1]);
                if same(a, tail) {
                    line.push_back(b);
                } else if same(b, tail) {
                    line.push_back(a);
                } else if same(b, head) {
                    line.push_front(a);
                } else if same(a, head) {
                    line.push_front(b);
                } else {
                    continue;
                }
                pending.swap_remove(k);
                grew = true;
                break;
            }
        }
        lines.push(line.into_iter().collect());
    }
    lines
}

/// The front's lines, each bend rounded by `inset` without moving its ends or exposing the land's
/// sharp corners (paint.ts's `frontPathData`).
fn front_path(lines: &[Vec<Point>], inset: f64) -> Option<Path> {
    let same = |a: Point, b: Point| (a.0 - b.0).hypot(a.1 - b.1) < 1e-9;
    let mut path = PathBuilder::new();
    for line in lines {
        // Voronoi edges can collapse to a point; never divide by their length.
        let mut points: Vec<Point> = Vec::with_capacity(line.len());
        for &p in line {
            if points.last().is_none_or(|&q| !same(p, q)) {
                points.push(p);
            }
        }
        let closed = points.len() > 2 && same(points[0], points[points.len() - 1]);
        if closed {
            points.pop();
        }
        let n = points.len();
        if n < 2 {
            continue;
        }
        if n < 3 || inset <= 0.0 {
            path.move_to(points[0].0 as f32, points[0].1 as f32);
            for p in &points[1..] {
                path.line_to(p.0 as f32, p.1 as f32);
            }
            if closed {
                path.close();
            }
            continue;
        }
        // Each corner's way in and out, a cut back along its edges: at most half of either, so
        // short segments can't fold back.
        let corners: Vec<(Point, Point, Point)> = (0..n)
            .map(|k| {
                let p = points[k];
                if !closed && (k == 0 || k == n - 1) {
                    return (p, p, p);
                }
                let a = points[(k + n - 1) % n];
                let b = points[(k + 1) % n];
                let before = (a.0 - p.0).hypot(a.1 - p.1);
                let after = (b.0 - p.0).hypot(b.1 - p.1);
                let cut = inset.min(before / 2.0).min(after / 2.0);
                let enter = (
                    p.0 + (a.0 - p.0) * cut / before,
                    p.1 + (a.1 - p.1) * cut / before,
                );
                let leave = (
                    p.0 + (b.0 - p.0) * cut / after,
                    p.1 + (b.1 - p.1) * cut / after,
                );
                (p, enter, leave)
            })
            .collect();
        let start = corners[0].2;
        path.move_to(start.0 as f32, start.1 as f32);
        for k in 1..n + usize::from(closed) {
            let (p, enter, leave) = corners[k % n];
            path.line_to(enter.0 as f32, enter.1 as f32);
            if closed || k < n - 1 {
                path.quad_to(p.0 as f32, p.1 as f32, leave.0 as f32, leave.1 as f32);
            }
        }
        if closed {
            path.close();
        }
    }
    path.finish()
}

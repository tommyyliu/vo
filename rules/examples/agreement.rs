//! Plays seeded games with the native rules and prints them for `rules/wasm/agree.mjs`, which
//! replays them through the WebAssembly the browser runs. One game per line, as JSON: its
//! radius and komi, its moves, and after each move the position's fingerprint and both scores,
//! as the hex of their bits, so the comparison is exact.
//!
//! Most moves are snapped onto corners of the legal set, where stones touch and the geometry is
//! at its most degenerate, which is where two builds would disagree if they ever did.
//!
//!     cargo run -p rules --release --example agreement

use rules::{
    Analysis, Color, MoveResult, Phase, Point, Position, nearest_legal_placement, pass, place,
};

const GAMES_PER_SIZE: u64 = 8;
const MOST_MOVES: usize = 150;

fn main() {
    for size in [9_u32, 13, 19] {
        let radius = 1.0 / (2.0 * f64::from(size));
        for seed in 1..=GAMES_PER_SIZE {
            println!("{}", play_one(radius, 0.04, seed * 1000 + u64::from(size)));
        }
    }
}

/// One seeded game, as a line of JSON.
fn play_one(radius: f64, komi: f64, seed: u64) -> String {
    let mut random = Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
    let mut position = Position::new(radius, Vec::new(), Color::Black).with_komi(komi);
    let mut moves = Vec::new();
    let mut after = Vec::new();

    while moves.len() < MOST_MOVES && position.phase() == Phase::Playing {
        let (chosen, result) = if random.next() < 0.03 {
            ("{\"kind\":\"pass\"}".to_owned(), pass(&position))
        } else {
            let vertices = Analysis::new(&position).legal_vertices;
            let query = if !vertices.is_empty() && random.next() < 0.75 {
                vertices[(random.next() * vertices.len() as f64) as usize]
            } else {
                Point::new(random.next(), random.next())
            };
            let snapped = nearest_legal_placement(&position, query);
            if !snapped.legal {
                break; // the board is full
            }
            let (x, y) = (snapped.point.x, snapped.point.y);
            (
                format!("{{\"kind\":\"place\",\"x\":{x:?},\"y\":{y:?}}}"),
                place(&position, x, y),
            )
        };
        let MoveResult {
            position: next,
            analysis,
            ..
        } = result.expect("a snapped move is legal");
        moves.push(chosen);
        after.push(format!(
            "{{\"fingerprint\":\"{:016x}\",\"black\":\"{:016x}\",\"white\":\"{:016x}\"}}",
            next.fingerprint(),
            analysis.score.black.to_bits(),
            analysis.score.white.to_bits()
        ));
        position = next;
    }

    format!(
        "{{\"radius\":{radius:?},\"komi\":{komi:?},\"moves\":[{}],\"after\":[{}]}}",
        moves.join(","),
        after.join(",")
    )
}

/// xorshift64: the same numbers on every machine, with nothing to depend on.
struct Random(u64);

impl Random {
    /// A number in [0, 1).
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1_u64 << 53) as f64
    }
}

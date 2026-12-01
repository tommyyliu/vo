//! Plays seeded random games and reports the time, plus a checksum of every move's outcome.
//! The checksum must not change when the rules are refactored; the time may.
//!
//!     cargo run -p rules --release --example bench

use std::time::Instant;

use rules::{Color, MoveResult, Point, Position, nearest_legal_placement, pass, place};

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn mix(hash: &mut u64, value: u64) {
    *hash = (*hash ^ value).wrapping_mul(0x100000001b3);
}

fn record(hash: &mut u64, result: &MoveResult) {
    for stone in result.position.stones() {
        mix(hash, stone.x.to_bits());
        mix(hash, stone.y.to_bits());
        mix(hash, matches!(stone.color, Color::Black) as u64);
    }
    mix(hash, result.analysis.score.black.to_bits());
    mix(hash, result.analysis.score.white.to_bits());
    mix(hash, result.removed.len() as u64);
    mix(hash, result.events.len() as u64);
}

fn game(size: u32, moves: u32, seed: u64, hash: &mut u64) -> u32 {
    let mut rng = Rng(seed);
    let mut position = Position::new(1.0 / (2.0 * f64::from(size)), vec![], Color::Black);
    let mut played = 0;
    for _ in 0..moves {
        let aim = Point::new(rng.next(), rng.next());
        let nearest = nearest_legal_placement(&position, aim);
        let result = if nearest.legal {
            place(&position, nearest.point.x, nearest.point.y)
        } else {
            pass(&position)
        };
        let Ok(result) = result else { break };
        record(hash, &result);
        played += 1;
        position = result.position;
    }
    played
}

fn main() {
    let mut hash = 0xcbf29ce484222325u64;
    for (size, moves) in [(9, 60), (13, 110), (19, 200)] {
        let start = Instant::now();
        let mut total = 0;
        for seed in 1..=5 {
            total += game(size, moves, seed, &mut hash);
        }
        let time = start.elapsed();
        println!(
            "size {size:>2}: {total:>4} moves in {time:>10.2?}  ({:.2?}/move)",
            time / total.max(1)
        );
    }
    println!("checksum {hash:016x}");
}

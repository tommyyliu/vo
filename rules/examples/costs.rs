//! What playing a game costs natively, as the server plays it: the time a move takes, the time a
//! whole game takes to replay (as a room does when it opens one), the time taking a move back
//! takes, and the memory a game being played keeps. Run it before and after a change to the rules or to how a game is kept:
//!
//!     cargo run -p rules --release --example costs
//!
//! Its browser counterpart is `wasm/costs.mjs`.

use std::alloc::{GlobalAlloc, Layout, System};
use std::hint::black_box;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use rules::{
    Color, MoveResult, Point, Position, Undo, nearest_legal_placement, pass, place, unplay,
};

/// The system allocator, counting the bytes allocated and not yet freed.
struct Counting;

static LIVE: AtomicUsize = AtomicUsize::new(0);

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        LIVE.fetch_add(layout.size(), Ordering::Relaxed);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

/// Bytes allocated and not yet freed.
fn live() -> usize {
    LIVE.load(Ordering::Relaxed)
}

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

/// A move, as a game's record keeps it.
#[derive(Clone, Copy)]
enum Chosen {
    Place(f64, f64),
    Pass,
}

fn play(position: &Position, chosen: Chosen) -> MoveResult {
    match chosen {
        Chosen::Place(x, y) => place(position, x, y),
        Chosen::Pass => pass(position),
    }
    .expect("a recorded move replays")
}

/// A seeded game on a board `size` stones across, `moves` long or until it ends: each move the
/// legal placement nearest a random point, or a pass when none fits.
fn random_game(size: u32, moves: usize, seed: u64) -> (Position, Vec<Chosen>) {
    let start = Position::new(1.0 / (2.0 * f64::from(size)), vec![], Color::Black)
        .with_komi(28.0 / (4.0 * f64::from(size * size)));
    let mut rng = Rng(seed);
    let mut position = start.clone();
    let mut record = Vec::new();
    while record.len() < moves {
        let nearest = nearest_legal_placement(&position, Point::new(rng.next(), rng.next()));
        let chosen = if nearest.legal {
            Chosen::Place(nearest.point.x, nearest.point.y)
        } else {
            Chosen::Pass
        };
        let Ok(result) = (match chosen {
            Chosen::Place(x, y) => place(&position, x, y),
            Chosen::Pass => pass(&position),
        }) else {
            break;
        };
        record.push(chosen);
        position = result.position;
    }
    (start, record)
}

/// The shortest of five runs of `run`, in milliseconds.
fn fastest(mut run: impl FnMut()) -> f64 {
    (0..5)
        .map(|_| {
            let began = Instant::now();
            run();
            began.elapsed().as_secs_f64() * 1000.0
        })
        .fold(f64::MAX, f64::min)
}

fn replay(start: &Position, record: &[Chosen]) -> Position {
    record.iter().fold(start.clone(), |position, &chosen| {
        play(&position, chosen).position
    })
}

/// The position after every move of `record`, and what it takes to take each back.
fn replay_keeping_undos(start: &Position, record: &[Chosen]) -> (Position, Vec<Undo>) {
    let mut undos = Vec::with_capacity(record.len());
    let end = record.iter().fold(start.clone(), |position, &chosen| {
        let result = play(&position, chosen);
        undos.push(result.undo);
        result.position
    });
    (end, undos)
}

fn main() {
    println!("native rules, as the server plays them (fastest of 5 runs)");
    for (size, moves) in [(9, 80), (13, 150), (19, 250)] {
        let (start, record) = random_game(size, moves, 7);
        let played = record.len() as f64;

        // A move, played from the position the last left, its caches warm.
        let replay_ms = fastest(|| {
            black_box(replay(&start, &record));
        });

        // What a room keeps: the position after every move, caches and all.
        let before = live();
        let kept = replay(&start, &record);
        let position_bytes = live() - before;
        let stones = kept.stones().len();
        drop(kept);

        // What a room keeps to take moves back: a diff for every move.
        let (end, undos) = replay_keeping_undos(&start, &record);
        let before = live();
        let kept = undos.clone();
        let undo_bytes = live() - before;
        drop(kept);

        // Taking every move back, last first.
        let unplay_ms = fastest(|| {
            black_box(
                undos
                    .iter()
                    .rev()
                    .fold(end.clone(), |position, undo| unplay(&position, undo)),
            );
        });

        // The move after an undo, from a position `unplay` made, its caches empty.
        let mut cold = Vec::with_capacity(record.len());
        let mut position = start.clone();
        for &chosen in &record {
            let result = play(&position, chosen);
            cold.push((unplay(&result.position, &result.undo), chosen));
            position = result.position;
        }
        let after_undo_ms = fastest(|| {
            for (position, chosen) in &cold {
                black_box(play(position, *chosen));
            }
        });

        println!(
            "size {size:>2}: {:>3} moves, {stones:>3} stones left | move {:>6.1} µs | replay {:>6.2} ms | room's position {:>6.1} KB",
            record.len(),
            replay_ms * 1000.0 / played,
            replay_ms,
            position_bytes as f64 / 1000.0,
        );
        println!(
            "         unplay {:>6.1} µs | move after an undo {:>6.1} µs | every move's diff {:>6.1} KB",
            unplay_ms * 1000.0 / played,
            after_undo_ms * 1000.0 / played,
            undo_bytes as f64 / 1000.0,
        );
    }
}

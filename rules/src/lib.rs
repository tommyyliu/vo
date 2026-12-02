#![forbid(unsafe_code)]

mod analysis;
mod game;
mod legal_set;
mod model;
mod numeric;
mod voronoi;

pub use analysis::{Analysis, Outcome, Score, Settlement};
pub use game::{GameEvent, MoveError, MoveResult, Undo, pass, place, unplay};
pub use legal_set::{
    Nearest, nearest as nearest_legal_placement, nearest_with as nearest_legal_placement_with,
};
pub use model::{Color, Phase, Position, Stone, Validation, ValidationIssue};
pub use voronoi::{Cell, Edge, EdgeSource, Geometry, Point};

/// Which rules these are: a digest of this crate's source, made by `build.rs`. The server and
/// the browser's WebAssembly are built from the same source, so a browser whose version differs
/// was loaded before the rules changed and has to reload.
pub const VERSION: &str = env!("RULES_VERSION");

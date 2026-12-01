use std::sync::{Arc, OnceLock};

use crate::legal_set::LegalSetIndex;
use crate::voronoi::SharedCells;

use crate::numeric::{self, COORDINATE_EPSILON};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Color {
    Black,
    White,
}

impl Color {
    #[must_use]
    pub const fn other(self) -> Self {
        match self {
            Self::Black => Self::White,
            Self::White => Self::Black,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stone {
    pub x: f64,
    pub y: f64,
    pub color: Color,
}

impl Stone {
    #[must_use]
    pub const fn new(x: f64, y: f64, color: Color) -> Self {
        Self { x, y, color }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Phase {
    Playing,
    Finished,
}

/// A position's [`LegalSetIndex`], built on first use and kept with the position.
///
/// Settlement and the legal-set vertices both read it, and it was once built for
/// each. It is a function of the stones and radius alone, so
/// it plays no part in equality, and every constructor taking new stones starts
/// from an empty cache.
#[derive(Clone, Default)]
struct LegalIndexCache {
    own: OnceLock<Arc<LegalSetIndex>>,
    /// Only valid while `stones` is the parent's stones plus one appended.
    parent: Option<Arc<LegalSetIndex>>,
}

/// This position's Voronoi cells, and the parent's for building them from.
///
/// Derived data like [`LegalIndexCache`], so it never affects equality.
#[derive(Clone, Default)]
struct GeometryCache {
    own: OnceLock<SharedCells>,
    /// Only valid while `stones` is the parent's stones plus one appended.
    parent: Option<SharedCells>,
}

impl PartialEq for GeometryCache {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

impl std::fmt::Debug for GeometryCache {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("GeometryCache")
    }
}

impl PartialEq for LegalIndexCache {
    fn eq(&self, _other: &Self) -> bool {
        true
    }
}

impl std::fmt::Debug for LegalIndexCache {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("LegalIndexCache")
    }
}

/// Set once this position is known to validate, so it need not be checked again.
///
/// Derived data like [`LegalIndexCache`], so it never affects equality. Validation
/// is quadratic in stones, and a bot's search plays a move per simulation.
/// Proof: [E11].
#[derive(Clone, Debug, Default)]
struct ValidityCache(OnceLock<()>);

impl PartialEq for ValidityCache {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Position {
    legal_index: LegalIndexCache,
    geometry: GeometryCache,
    known_valid: ValidityCache,
    radius: f64,
    stones: Vec<Stone>,
    to_move: Color,
    consecutive_passes: u32,
    phase: Phase,
    /// Area subtracted from Black's lead when the game is scored.
    ///
    /// Voronoi area is a fraction of the board, so komi is one too rather than
    /// a stone count: 0.18 means White is spotted eighteen percent of the
    /// board. Measured on games played to the ply cap, Black led by a median
    /// of 0.181 and won twelve of thirteen, so an unbalanced game is close to
    /// decided before either side moves.
    ///
    /// Part of the position because it changes who won: the same stones under
    /// different komi score differently, so a server and a browser that
    /// disagree about it are not playing the same game.
    komi: f64,
}

impl Position {
    #[must_use]
    pub fn new(radius: f64, stones: Vec<Stone>, to_move: Color) -> Self {
        Self {
            legal_index: LegalIndexCache::default(),
            geometry: GeometryCache::default(),
            known_valid: ValidityCache::default(),
            radius,
            stones,
            to_move,
            consecutive_passes: 0,
            phase: Phase::Playing,
            komi: 0.0,
        }
    }

    /// This position's Voronoi cells, shared with its children. See [E8].
    pub(crate) fn shared_cells(&self) -> &SharedCells {
        self.geometry
            .own
            .get_or_init(|| Arc::clone(&crate::voronoi::compute(self).cells))
    }

    /// Records cells already computed for exactly these stones.
    pub(crate) fn store_cells(&self, cells: SharedCells) {
        let _ = self.geometry.own.set(cells);
    }

    pub(crate) fn parent_cells(&self) -> Option<&SharedCells> {
        self.geometry.parent.as_ref()
    }

    /// Records the cells of the position this one extends by its last stone.
    pub(crate) fn link_parent_cells(&mut self, cells: SharedCells) {
        self.geometry.parent = Some(cells);
    }

    /// Whether this position is playable, remembering a yes.
    pub(crate) fn is_valid(&self) -> bool {
        let valid = self.known_valid.0.get().is_some() || self.validate().is_playable();
        if valid {
            self.mark_valid();
        }
        valid
    }

    /// Records that these stones validate, which the caller has established.
    pub(crate) fn mark_valid(&self) {
        let _ = self.known_valid.0.set(());
    }

    /// [`Self::validate`], without the work when the answer is already known.
    pub(crate) fn validation(&self) -> Validation {
        if self.known_valid.0.get().is_some() {
            Validation::default()
        } else {
            self.validate()
        }
    }

    /// Takes `other`'s legal-set index, if it has one. `other` must hold the same
    /// radius and stones, which are all the index depends on.
    pub(crate) fn adopt_legal_index(&self, other: &Self) {
        debug_assert_eq!(self.stones, other.stones);
        debug_assert!(self.radius.to_bits() == other.radius.to_bits());
        if let Some(index) = other.legal_index.own.get() {
            let _ = self.legal_index.own.set(Arc::clone(index));
        }
    }

    /// Records the index of the position this one extends by its last stone.
    pub(crate) fn link_parent_index(&mut self, index: Arc<LegalSetIndex>) {
        self.legal_index.parent = Some(index);
    }

    /// This position's legal-set index, shared by everything that needs it.
    #[must_use]
    pub fn legal_index(&self) -> &Arc<LegalSetIndex> {
        self.legal_index.own.get_or_init(|| {
            Arc::new(match &self.legal_index.parent {
                Some(parent) => parent.extended(self),
                None => LegalSetIndex::build(self),
            })
        })
    }

    /// The same position scored with `komi` subtracted from Black's lead.
    #[must_use]
    pub fn with_komi(mut self, komi: f64) -> Self {
        self.komi = komi;
        self
    }

    /// The same position with `passes` consecutive passes already played.
    ///
    /// For reconstructing a position from an external record, where the stones
    /// are known but the pass count is carried separately. It is not optional
    /// information: a bot's search that believes nobody has passed does not know that
    /// passing now would end the game, so it cannot pass to close out a win and
    /// cannot see that passing while behind loses on the spot. `new` starts at
    /// zero, which is the assumption that reads as "no passes yet" and is wrong
    /// exactly when the endgame starts.
    ///
    /// Two passes end the game, so that count moves the phase to
    /// [`Phase::Finished`] and the turn stays with whoever was to move, matching
    /// what playing the second pass would have produced.
    #[must_use]
    pub fn with_passes(mut self, passes: u32) -> Self {
        self.consecutive_passes = passes;
        self.phase = if passes >= 2 {
            Phase::Finished
        } else {
            Phase::Playing
        };
        self
    }

    #[must_use]
    pub const fn komi(&self) -> f64 {
        self.komi
    }

    #[must_use]
    pub const fn radius(&self) -> f64 {
        self.radius
    }

    #[must_use]
    pub fn stones(&self) -> &[Stone] {
        &self.stones
    }

    #[must_use]
    pub const fn to_move(&self) -> Color {
        self.to_move
    }

    #[must_use]
    pub const fn consecutive_passes(&self) -> u32 {
        self.consecutive_passes
    }

    /// A digest of everything this position is made of: radius, komi, the side to move, the
    /// pass count, and every stone in order, bit for bit. Positions with equal parts have equal
    /// fingerprints, so a browser and the server can check they agree without sending the whole
    /// board. FNV-1a, 64-bit: it catches mistakes, and is not meant to stand up to an adversary.
    #[must_use]
    pub fn fingerprint(&self) -> u64 {
        fn color_byte(color: Color) -> u8 {
            match color {
                Color::Black => b'B',
                Color::White => b'W',
            }
        }
        let mut bytes = Vec::with_capacity(21 + 17 * self.stones.len());
        bytes.extend(self.radius.to_bits().to_le_bytes());
        bytes.extend(self.komi.to_bits().to_le_bytes());
        bytes.push(color_byte(self.to_move));
        bytes.extend(self.consecutive_passes.to_le_bytes());
        for stone in &self.stones {
            bytes.extend(stone.x.to_bits().to_le_bytes());
            bytes.extend(stone.y.to_bits().to_le_bytes());
            bytes.push(color_byte(stone.color));
        }
        bytes
            .iter()
            .fold(0xcbf2_9ce4_8422_2325, |digest: u64, &byte| {
                (digest ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
            })
    }

    #[must_use]
    pub const fn phase(&self) -> Phase {
        self.phase
    }

    #[must_use]
    pub fn validate(&self) -> Validation {
        let mut issues = Vec::new();
        let radius = self.radius;
        if !radius.is_finite() || radius <= 0.0 || radius >= 0.5 {
            issues.push(ValidationIssue::InvalidRadius);
        }

        for (index, stone) in self.stones.iter().enumerate() {
            if !stone.x.is_finite() || !stone.y.is_finite() {
                issues.push(ValidationIssue::NonFiniteStone { index });
                continue;
            }
            if stone.x < radius - COORDINATE_EPSILON
                || stone.x > 1.0 - radius + COORDINATE_EPSILON
                || stone.y < radius - COORDINATE_EPSILON
                || stone.y > 1.0 - radius + COORDINATE_EPSILON
            {
                issues.push(ValidationIssue::StoneOutsideBoard { index });
            }
            for (other_index, other) in self.stones[..index].iter().enumerate() {
                // `length`, not `hypot`: this runs O(n^2) per call, and vgo's
                // self-play called it 3000 times a second at 28 stones -- over a
                // million hypots a second, 6% of its CPU in a stack profile. `hypot` is
                // correctly rounded and guards against intermediate overflow,
                // neither of which board coordinates in [0, 1] need. See
                // `numeric::length_agrees_with_hypot_over_board_coordinates`.
                let distance = numeric::length(stone.x - other.x, stone.y - other.y);
                if distance < 2.0 * radius - COORDINATE_EPSILON {
                    issues.push(ValidationIssue::OverlappingStones {
                        first: other_index,
                        second: index,
                    });
                }
            }
        }
        Validation { issues }
    }

    /// The same position with a different stone list, keeping radius, komi,
    /// turn and pass count.
    pub(crate) fn with_stones(&self, stones: Vec<Stone>) -> Self {
        let mut next = self.clone();
        next.stones = stones;
        // The clone brought the old stones' index with it.
        next.legal_index = LegalIndexCache::default();
        next.geometry = GeometryCache::default();
        next.known_valid = ValidityCache::default();
        next
    }

    /// The position after a placement.
    ///
    /// `changed` is false when the move left the board exactly as it was: a
    /// stone placed with no liberties, self-captured in the same move, taking
    /// nothing with it. That is a pass in every respect except that it used to
    /// reset the pass counter, which made it a *better* stall than passing --
    /// two passes end the game and score it, while two no-op suicides end
    /// nothing.
    ///
    /// Both sides learned to abuse that. In vgo's games between two close
    /// models, half the game could be one side suiciding while the other
    /// passed, neither able to end it. In its self-play 3.8% of all transitions
    /// were no-ops -- twice the pass rate -- and the games containing a run of
    /// four or more reached the ply cap 88% of the time against 0% for games
    /// without one, with a median of 34 wasted plies out of 100.
    ///
    /// Counting a no-op as a pass closes it: two in a row now end the game and
    /// score it, so stalling loses to whoever is ahead on the board. With
    /// `changed` false this builds exactly the position `after_pass` does: [E19].
    pub(crate) fn after_placement(&self, stones: Vec<Stone>, changed: bool) -> Self {
        let passes = if changed {
            0
        } else {
            self.consecutive_passes + 1
        };
        let finished = passes >= 2;
        Self {
            legal_index: LegalIndexCache::default(),
            geometry: GeometryCache::default(),
            known_valid: ValidityCache::default(),
            radius: self.radius,
            stones,
            to_move: if finished {
                self.to_move
            } else {
                self.to_move.other()
            },
            consecutive_passes: passes,
            phase: if finished {
                Phase::Finished
            } else {
                Phase::Playing
            },
            // Carried, not reset: komi belongs to the game, not the ply.
            komi: self.komi,
        }
    }

    pub(crate) fn after_pass(&self) -> Self {
        let passes = self.consecutive_passes + 1;
        let finished = passes >= 2;
        Self {
            legal_index: LegalIndexCache::default(),
            geometry: GeometryCache::default(),
            known_valid: ValidityCache::default(),
            radius: self.radius,
            stones: self.stones.clone(),
            to_move: if finished {
                self.to_move
            } else {
                self.to_move.other()
            },
            consecutive_passes: passes,
            phase: if finished {
                Phase::Finished
            } else {
                Phase::Playing
            },
            komi: self.komi,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ValidationIssue {
    InvalidRadius,
    NonFiniteStone { index: usize },
    StoneOutsideBoard { index: usize },
    OverlappingStones { first: usize, second: usize },
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Validation {
    issues: Vec<ValidationIssue>,
}

impl Validation {
    #[must_use]
    pub fn is_playable(&self) -> bool {
        self.issues.is_empty()
    }

    #[must_use]
    pub fn issues(&self) -> &[ValidationIssue] {
        &self.issues
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_parent_link_never_outlives_its_stones() {
        use std::sync::Arc;

        let stone = |x, color| Stone::new(x, 0.5, color);
        let parent = Position::new(0.05, vec![stone(0.2, Color::Black)], Color::White);
        let cells = Arc::clone(parent.shared_cells());
        let mut child =
            parent.with_stones(vec![stone(0.2, Color::Black), stone(0.7, Color::White)]);
        child.link_parent_cells(cells);
        assert!(child.clone().parent_cells().is_some());
        // Same stone count as the linked child, so only the reset can catch this.
        let moved = child.with_stones(vec![stone(0.4, Color::Black), stone(0.7, Color::White)]);
        assert!(moved.parent_cells().is_none());
    }

    #[test]
    fn a_legal_index_never_outlives_its_stones() {
        use std::sync::Arc;

        // A stone in the corner removes that corner's vertex, so the two sets differ.
        let first = Stone::new(0.06, 0.06, Color::Black);
        let position = Position::new(0.05, vec![first], Color::White);
        let before = position.legal_index().vertices().to_vec();
        let moved = position.with_stones(vec![Stone::new(0.94, 0.94, Color::Black)]);
        assert_eq!(
            moved.legal_index().vertices(),
            crate::legal_set::vertices(&moved)
        );
        assert_ne!(moved.legal_index().vertices(), before);
        // A clone shares the built index.
        let clone = position.clone();
        assert!(Arc::ptr_eq(position.legal_index(), clone.legal_index()));
        // And the cache plays no part in equality.
        assert_eq!(Position::new(0.05, vec![first], Color::White), position);
    }

    use super::{Color, Phase, Position, Stone, ValidationIssue};

    #[test]
    fn tangent_stones_are_playable() {
        let position = Position::new(
            0.1,
            vec![
                Stone::new(0.4, 0.5, Color::Black),
                Stone::new(0.6, 0.5, Color::White),
            ],
            Color::Black,
        );
        assert!(position.validate().is_playable());
    }

    #[test]
    fn duplicate_centers_are_rejected() {
        let position = Position::new(
            0.05,
            vec![
                Stone::new(0.5, 0.5, Color::Black),
                Stone::new(0.5, 0.5, Color::White),
            ],
            Color::Black,
        );
        assert_eq!(
            position.validate().issues(),
            &[ValidationIssue::OverlappingStones {
                first: 0,
                second: 1,
            }]
        );
    }

    #[test]
    fn stones_must_fit_inside_the_board() {
        let position = Position::new(0.1, vec![Stone::new(0.02, 0.5, Color::Black)], Color::White);
        assert_eq!(
            position.validate().issues(),
            &[ValidationIssue::StoneOutsideBoard { index: 0 }]
        );
    }

    /// A reconstructed position must know how many passes it inherited, or the
    /// a bot's search cannot see that passing ends the game. Two passes must also land
    /// on the same state playing the second pass would have produced -- finished,
    /// with the turn left where it was rather than handed over.
    #[test]
    fn a_reconstructed_position_carries_its_pass_count() {
        let base = Position::new(0.1, Vec::new(), Color::Black);
        assert_eq!(base.consecutive_passes(), 0);

        let one = base.clone().with_passes(1);
        assert_eq!(one.consecutive_passes(), 1);
        assert_eq!(one.phase(), Phase::Playing);
        assert_eq!(one.to_move(), Color::Black);

        let two = base.clone().with_passes(2);
        assert_eq!(two.phase(), Phase::Finished);
        assert_eq!(two.to_move(), Color::Black);

        // Reconstructing must agree with playing it out: one pass from `one`
        // ends the game, and lands where `with_passes(2)` says it does.
        let played = crate::pass(&one).expect("a pass is legal here").position;
        assert_eq!(played.phase(), two.phase());
        assert_eq!(played.consecutive_passes(), two.consecutive_passes());
        assert_eq!(played.to_move(), two.to_move());
    }

    /// Equal positions agree, and changing any part changes the fingerprint.
    #[test]
    fn a_fingerprint_covers_every_part_of_a_position() {
        let stones = vec![
            Stone::new(0.3, 0.4, Color::Black),
            Stone::new(0.7, 0.6, Color::White),
        ];
        let base = Position::new(0.05, stones.clone(), Color::Black).with_komi(0.09);
        assert_eq!(base.fingerprint(), base.clone().fingerprint());

        let mut moved = stones.clone();
        moved[1].x = 0.7_f64.next_up();
        let mut recolored = stones.clone();
        recolored[0].color = Color::White;
        let changed = [
            Position::new(0.05_f64.next_up(), stones.clone(), Color::Black).with_komi(0.09),
            base.clone().with_komi(0.04),
            Position::new(0.05, stones.clone(), Color::White).with_komi(0.09),
            base.clone().with_passes(1),
            Position::new(0.05, moved, Color::Black).with_komi(0.09),
            Position::new(0.05, recolored, Color::Black).with_komi(0.09),
            Position::new(0.05, stones[..1].to_vec(), Color::Black).with_komi(0.09),
        ];
        for other in &changed {
            assert_ne!(other.fingerprint(), base.fingerprint(), "{other:?}");
        }
    }
}

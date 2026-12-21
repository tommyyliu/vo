//! How large a review's tree may be. The server keeps a tree as the SGF a browser wrote and never
//! reads the moves in it, but it does count its nodes. Every page that opens the review, or lists
//! it on Watch, reads the whole tree, so one that would be too much for them isn't kept.

/// The most a tree may hold, in bytes: 256 KiB, some 6,000 moves, ten times what even a long game
/// gone over closely comes to. Whoever leads sends all of it to everyone after each change.
pub const LARGEST_TREE: usize = 1 << 18;
/// The most nodes a tree may have: as many as `LARGEST_TREE` holds when each is a move. Empty ones
/// take so little room that far more of them would fit.
const MOST_NODES: usize = 6_000;
/// The most nodes any line of a tree may have, from the start to its end: over twice what a long
/// game comes to. A page reads a line one call inside another, and runs out of stack somewhere
/// past 2,500.
pub const LONGEST_LINE: usize = 1_000;

/// Whether `tree` is small enough to keep.
pub fn fits(tree: &str) -> bool {
    if tree.len() > LARGEST_TREE {
        return false;
    }
    let Size { nodes, longest } = size(tree);
    nodes <= MOST_NODES && longest <= LONGEST_LINE
}

#[derive(Debug, PartialEq)]
struct Size {
    nodes: usize,
    /// How many nodes its longest line has.
    longest: usize,
}

/// Counts the nodes of an SGF tree: each starts with a semicolon, and a bracket opens a variation,
/// which goes on from the node before it. A tree that isn't well formed is counted as far as it
/// makes sense: no page can read it anyway.
fn size(tree: &str) -> Size {
    let mut size = Size {
        nodes: 0,
        longest: 0,
    };
    // How far along its line the last node read is, and how far along each variation still open
    // left the line it's from.
    let mut along = 0;
    let mut left_at = Vec::new();
    let mut bytes = tree.bytes();
    while let Some(byte) = bytes.next() {
        match byte {
            b';' => {
                along += 1;
                size.nodes += 1;
                size.longest = size.longest.max(along);
            }
            b'(' => left_at.push(along),
            b')' => along = left_at.pop().unwrap_or(0),
            b'[' => skip_value(&mut bytes),
            _ => {}
        }
    }
    size
}

/// Reads to the end of a property's value, which may have any of a tree's own marks in it: the
/// bracket that closes it is the first with no backslash before it.
fn skip_value(bytes: &mut impl Iterator<Item = u8>) {
    while let Some(byte) = bytes.next() {
        match byte {
            b'\\' => {
                bytes.next();
            }
            b']' => return,
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{LARGEST_TREE, LONGEST_LINE, MOST_NODES, Size, fits, size};

    #[test]
    fn a_tree_is_counted_by_its_nodes_and_its_longest_line() {
        let tree = "(;GM[VO];B[0.5,0.5](;W[0.3,0.3];B[0.7,0.7])(;W[0.2,0.2]))";
        assert_eq!(
            size(tree),
            Size {
                nodes: 5,
                longest: 4
            }
        );
    }

    #[test]
    fn what_is_said_of_a_node_adds_none() {
        let tree = r"(;C[a smile ;(, a bracket \], a backslash \\];B[])";
        assert_eq!(
            size(tree),
            Size {
                nodes: 2,
                longest: 2
            }
        );
    }

    #[test]
    fn a_tree_too_much_for_a_page_does_not_fit() {
        let line = |nodes: usize| format!("({})", ";".repeat(nodes));
        assert!(fits(&line(LONGEST_LINE)));
        assert!(!fits(&line(LONGEST_LINE + 1)), "one line, too long");

        let nested = |nodes: usize| format!("{}{}", "(;".repeat(nodes), ")".repeat(nodes));
        assert!(
            !fits(&nested(LONGEST_LINE + 1)),
            "the same line, each node a variation of its own"
        );

        let fan = |nodes: usize| format!("(;{})", "(;)".repeat(nodes - 1));
        assert!(fits(&fan(MOST_NODES)));
        assert!(!fits(&fan(MOST_NODES + 1)), "too many nodes");

        let note = |bytes: usize| format!("(;C[{}])", "x".repeat(bytes));
        assert!(!fits(&note(LARGEST_TREE)), "too many bytes");
    }
}

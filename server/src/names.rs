//! Guests' names: an adjective and an animal that start with the same letter, like Odd Otter.
//! The words are in names/adjectives.txt and names/animals.txt, one a line, to read and edit.
//!
//! A guest's name has a space in it, which an account's never can (see `auth::valid_name`), so
//! the two kinds of name never clash.

use std::sync::LazyLock;

use crate::random;

const ADJECTIVES: &str = include_str!("names/adjectives.txt");
const ANIMALS: &str = include_str!("names/animals.txt");

/// Every name there is without a number: each adjective with each animal of its letter.
static NAMES: LazyLock<Vec<(&str, &str)>> = LazyLock::new(|| {
    let animals: Vec<&str> = words(ANIMALS).collect();
    words(ADJECTIVES)
        .flat_map(|adjective| {
            animals
                .iter()
                .filter(move |animal| animal[..1] == adjective[..1])
                .map(move |animal| (adjective, *animal))
        })
        .collect()
});

/// A name drawn at random, each as likely as any other: "Odd Otter", or with `numbered`,
/// "Odd Otter 42", for when the names without numbers are running short.
pub fn draw(numbered: bool) -> Result<String, getrandom::Error> {
    let pick = random::below(NAMES.len() as u64)?;
    let (adjective, animal) = NAMES[usize::try_from(pick).expect("an index into NAMES")];
    let name = format!("{} {}", capitalized(adjective), capitalized(animal));
    if numbered {
        Ok(format!("{name} {}", 2 + random::below(98)?))
    } else {
        Ok(name)
    }
}

fn words(list: &'static str) -> impl Iterator<Item = &'static str> {
    list.lines().map(str::trim).filter(|line| !line.is_empty())
}

fn capitalized(word: &str) -> String {
    word[..1].to_uppercase() + &word[1..]
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::{ADJECTIVES, ANIMALS, NAMES, draw, words};

    #[test]
    fn every_word_is_plain_lowercase_and_listed_once() {
        let all: Vec<&str> = words(ADJECTIVES).chain(words(ANIMALS)).collect();
        for word in &all {
            assert!(
                word.chars().all(|c| c.is_ascii_lowercase()),
                "{word:?} isn't plain lowercase"
            );
        }
        let distinct: HashSet<&&str> = all.iter().collect();
        assert_eq!(distinct.len(), all.len(), "a word is listed twice");
    }

    #[test]
    fn every_word_is_in_some_name() {
        let named: HashSet<&str> = NAMES.iter().flat_map(|&(a, b)| [a, b]).collect();
        for word in words(ADJECTIVES).chain(words(ANIMALS)) {
            assert!(named.contains(word), "nothing alliterates with {word:?}");
        }
    }

    #[test]
    fn a_name_is_two_capitalized_words_with_a_space() {
        let name = draw(false).unwrap();
        let parts: Vec<&str> = name.split(' ').collect();
        assert_eq!(parts.len(), 2, "{name:?}");
        assert!(
            parts
                .iter()
                .all(|part| part.starts_with(|c: char| c.is_ascii_uppercase()))
        );
        assert_eq!(parts[0][..1], parts[1][..1], "{name:?} doesn't alliterate");

        let numbered = draw(true).unwrap();
        let number: u32 = numbered.rsplit(' ').next().unwrap().parse().unwrap();
        assert!((2..100).contains(&number), "{numbered:?}");
    }
}

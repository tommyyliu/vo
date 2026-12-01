//! Names the rules by their source. `RULES_VERSION` is a digest of every file under `src/`, so
//! any change to the rules gives a new version. A browser joining a game says which version it
//! runs, and the server, built from the same source, asks it to reload when the two differ.

use std::fs;
use std::path::{Path, PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=src");

    let mut files = Vec::new();
    collect_files(Path::new("src"), &mut files);
    files.sort();

    // FNV-1a, 64-bit: the same digest on every machine and toolchain.
    let mut digest: u64 = 0xcbf2_9ce4_8422_2325;
    for file in &files {
        let name = file.to_string_lossy();
        let contents = fs::read(file).expect("a readable source file");
        for &byte in name.as_bytes().iter().chain(&contents) {
            digest ^= u64::from(byte);
            digest = digest.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    println!("cargo:rustc-env=RULES_VERSION={digest:016x}");
}

fn collect_files(dir: &Path, files: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("a readable source directory") {
        let path = entry.expect("a readable directory entry").path();
        if path.is_dir() {
            collect_files(&path, files);
        } else {
            files.push(path);
        }
    }
}

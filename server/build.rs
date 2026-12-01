//! `sqlx::migrate!` copies the migrations into the binary when it compiles, but only notices
//! changes to files it already knew about. This makes a new migration rebuild the server too.

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}

# rules

The rules of Voronoi Go: which land each stone holds, where a stone may go, what a move takes, and
who is ahead. The server referees with this crate, and the browser runs it as WebAssembly through
`rules-wasm`, so the two can't disagree.

Copied unchanged from vgo's `crates/vgo-core` at commit `0d0db0f`. Vo owns it now: changes are made
here, not in vgo.

The `[ID]` citations in the source (such as `[E11]`) refer to lemmas in vgo's
[`spec/LEMMAS.md`](https://github.com/tommyyliu/vgo/blob/0d0db0f/spec/LEMMAS.md).

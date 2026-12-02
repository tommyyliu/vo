# rules

The rules of Voronoi Go: which land each stone holds, where a stone may go, what a move takes, and
who is ahead. The server referees with this crate, and the browser runs it as WebAssembly through
[`wasm/`](wasm), so the two can't disagree.

- [`spec/FORMAL.md`](spec/FORMAL.md): the rules, stated exactly.
- [`spec/RULES.md`](spec/RULES.md): the same rules in plain words.
- [`spec/LEMMAS.md`](spec/LEMMAS.md): what follows from the rules, and why the engine's shortcuts
  give the same answers. The source cites these by ID, such as `[E11]`.
- [`spec/ALGORITHMS.md`](spec/ALGORITHMS.md): what the engine computes, without the code.
- [`wasm/`](wasm): the `rules-wasm` crate, which exposes the rules to the browser as stateless calls
  over plain data. `wasm/build.sh` builds it into the client, and `node wasm/agree.mjs` then checks
  that the browser's build plays seeded games exactly as the native rules do.
- `examples/costs.rs` and [`wasm/costs.mjs`](wasm/costs.mjs): what playing, analysing and taking
  back moves costs, in time and memory, natively as the server plays and in the browser as the
  pages do. Run both before and after a change that could move those numbers.

The crate and its spec started as a copy of vgo-core and vgo's `spec/` at vgo commit `0d0db0f`.
Vo owns them now, and changes are made here.

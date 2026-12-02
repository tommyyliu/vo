// What a page and the server say over sockets, where every message is a JSON object whose `type`
// names it, and what the API answers.
// The types are the server's own (server/src/wire.rs and server/src/games.rs), written to ./bindings by
// `cargo test` (see .cargo/config.toml), so the two sides can't drift apart. Never edit those by hand:
// change the Rust, and run the tests. This file names the ones the client uses. Besides these
// messages, every socket carries a heartbeat, kept in ./socket.ts.

export type { ApiError } from "./bindings/ApiError";
export type { Clocks } from "./bindings/Clocks";
export type { ColorChoice } from "./bindings/ColorChoice";
export type { EndedBy } from "./bindings/EndedBy";
export type { Estimate } from "./bindings/Estimate";
export type { FromBrowser } from "./bindings/FromBrowser";
export type { FinishedGame } from "./bindings/FinishedGame";
export type { FromPlay } from "./bindings/FromPlay";
export type { GameRatings } from "./bindings/GameRatings";
export type { GameRecord } from "./bindings/GameRecord";
export type { GameResult } from "./bindings/GameResult";
export type { GameSummary } from "./bindings/GameSummary";
export type { Ladder } from "./bindings/Ladder";
export type { LobbyRefusal } from "./bindings/LobbyRefusal";
export type { Move } from "./bindings/Move";
export type { Notice } from "./bindings/Notice";
export type { PlayerName } from "./bindings/PlayerName";
export type { Presence } from "./bindings/Presence";
export type { Profile } from "./bindings/Profile";
export type { Refusal } from "./bindings/Refusal";
export type { Rematch } from "./bindings/Rematch";
export type { Rung } from "./bindings/Rung";
export type { Said } from "./bindings/Said";
export type { Searching } from "./bindings/Searching";
export type { Side } from "./bindings/Side";
export type { SideRating } from "./bindings/SideRating";
export type { SizeRating } from "./bindings/SizeRating";
export type { SizeRecord } from "./bindings/SizeRecord";
export type { ToBrowser } from "./bindings/ToBrowser";
export type { ToPlay } from "./bindings/ToPlay";
export type { UndoRequest } from "./bindings/UndoRequest";
export type { WatchedGame } from "./bindings/WatchedGame";
export type { Watching } from "./bindings/Watching";

// What a page and the server say over sockets, where every message is a JSON object whose `type`
// names it, and what the API answers.
// The types are the server's own (server/src/wire.rs, server/src/games.rs and the others they're
// in), written to ./bindings by `cargo test` (see .cargo/config.toml), so the two sides can't drift
// apart. Never edit those by hand: change the Rust, and run the tests. This file names the ones the
// client uses. Besides these messages, every socket carries a heartbeat, kept in ./socket.ts.

export type { ApiError } from "./bindings/ApiError";
export type { Clocks } from "./bindings/Clocks";
export type { EndedBy } from "./bindings/EndedBy";
export type { Estimate } from "./bindings/Estimate";
export type { FinishedGame } from "./bindings/FinishedGame";
export type { FromBrowser } from "./bindings/FromBrowser";
export type { FromPlay } from "./bindings/FromPlay";
export type { FromReview } from "./bindings/FromReview";
export type { GameRatings } from "./bindings/GameRatings";
export type { GameRecord } from "./bindings/GameRecord";
export type { GameResult } from "./bindings/GameResult";
export type { GameSummary } from "./bindings/GameSummary";
export type { Here } from "./bindings/Here";
export type { Ladder } from "./bindings/Ladder";
export type { LobbyRefusal } from "./bindings/LobbyRefusal";
export type { Move } from "./bindings/Move";
export type { NodePath } from "./bindings/NodePath";
export type { Notice } from "./bindings/Notice";
export type { Marking } from "./bindings/Marking";
export type { Me } from "./bindings/Me";
export type { PlayerName } from "./bindings/PlayerName";
export type { Presence } from "./bindings/Presence";
export type { Profile } from "./bindings/Profile";
export type { Refusal } from "./bindings/Refusal";
export type { Remark } from "./bindings/Remark";
export type { Remarked } from "./bindings/Remarked";
export type { Rematch } from "./bindings/Rematch";
export type { Reviewing } from "./bindings/Reviewing";
export type { ReviewRefusal } from "./bindings/ReviewRefusal";
export type { ReviewSummary } from "./bindings/ReviewSummary";
export type { SavedReview } from "./bindings/SavedReview";
export type { TreeToReview } from "./bindings/TreeToReview";
export type { Rung } from "./bindings/Rung";
export type { Said } from "./bindings/Said";
export type { Searching } from "./bindings/Searching";
export type { Side } from "./bindings/Side";
export type { SideRating } from "./bindings/SideRating";
export type { SizeRating } from "./bindings/SizeRating";
export type { SizeRecord } from "./bindings/SizeRecord";
export type { ToBrowser } from "./bindings/ToBrowser";
export type { ToPlay } from "./bindings/ToPlay";
export type { ToReview } from "./bindings/ToReview";
export type { UndoRequest } from "./bindings/UndoRequest";
export type { Waiter } from "./bindings/Waiter";
export type { WatchedGame } from "./bindings/WatchedGame";
export type { WatchedReview } from "./bindings/WatchedReview";
export type { Watching } from "./bindings/Watching";

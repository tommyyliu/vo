// Looks: colours only. Every look draws the same things; widths are screen pixels at radius 1/18 on a
// 720 px board, and scale with the stones (paint.ts, `unit`).

import type { Color } from "./scene";

export interface SideColors {
  /** The stone itself. */
  readonly stone: string;
  readonly rim: string;
  /**
   * The rim of a stone drawn small, beside a name or in a game's tree, where a bright rim is most of
   * what shows and the stone reads as a ring: `rim` unless the look says otherwise (smallRim()).
   */
  readonly smallRim?: string;
  /** Land a stone could still take. */
  readonly open: string;
  /** Land no stone can take. */
  readonly settled: string;
  /** A mark drawn on this side's stone, such as the last move. */
  readonly mark: string;
}

/** The line where the two sides' land meets. Any colour works; width 0 draws none. */
export interface FrontStyle {
  readonly color: string;
  readonly width: number;
  readonly core?: { readonly color: string; readonly width: number };
}

export interface Look {
  readonly name: string;
  /** What a player calls it. */
  readonly label: string;
  /** Around the board. */
  readonly page: string;
  /** Under the land; it shows only where nothing covers it. */
  readonly board: string;
  readonly front: FrontStyle;
  readonly rimWidth: number;
  /** A move being aimed: the ghost stone's opacity and the colour that marks what the move would change. */
  readonly aim: { readonly ghost: number; readonly ink: string };
  /** Quieter lines and text drawn on the look's page, such as the game tree's edges and move numbers. */
  readonly muted: string;
  readonly B: SideColors;
  readonly W: SideColors;
}

export function side(look: Look, c: Color): SideColors {
  return c === "B" ? look.B : look.W;
}

/** The rim of a side's stone drawn small. */
export function smallRim(colors: SideColors): string {
  return colors.smallRim ?? colors.rim;
}

/**
 * The wooden board: walnut for Black's land, maple for White's, with the traditional stones: Black's
 * a matte slate grey-black, White's a softer shell white. Its front is a 5 px pale gap, chosen over
 * a dark line and a gap with a core.
 */
export const wood: Look = {
  name: "wood",
  label: "Wood",
  page: "#f3eee4",
  board: "#e2c79a",
  front: { color: "#fbf6ea", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#1c1a18" },
  muted: "#7a6f60",
  B: { stone: "#2a2a2d", rim: "rgba(20,16,10,.8)", open: "#b88a5c", settled: "#7d5535", mark: "#fbf6ea" },
  W: { stone: "#f8f5ee", rim: "rgba(20,16,10,.7)", open: "#f4e4c0", settled: "#dfbf80", mark: "#1c1a18" },
};

// The cleaner looks come from the earlier board-design page (its "slate-sand", "slate-sand-night" and
// "two-inks"), with that page's widths in the scale wood uses here.

/** Black and white stones on a grey board: Black's land slate blue, White's sand. */
export const slate: Look = {
  name: "slate",
  label: "Slate and sand",
  page: "#f5f5f2",
  board: "#e8e7e2",
  front: { color: "#f5f5f2", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#1d2430" },
  muted: "#6b7280",
  B: { stone: "#1f232a", rim: "rgba(20,22,28,.7)", open: "#c6d6ee", settled: "#7c97c6", mark: "#f5f5f2" },
  W: { stone: "#fffdf8", rim: "rgba(20,22,28,.7)", open: "#f6dfbf", settled: "#dba768", mark: "#1d2430" },
};

/** The same picture on a dark board, for playing at night. */
export const night: Look = {
  name: "night",
  label: "Night",
  page: "#1c1c1f",
  board: "#2a2a2e",
  front: { color: "#1c1c1f", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#f6f2e9" },
  muted: "#8b93a3",
  // Small, a black stone is ringed only faintly, in the colour of the site's dark lines.
  B: { stone: "#0b0d11", rim: "rgba(255,255,255,.5)", smallRim: "#38383e", open: "#607eaf", settled: "#2f4368", mark: "#f6f2e9" },
  W: { stone: "#f6f2e9", rim: "rgba(0,0,0,.5)", open: "#c2a26e", settled: "#745c3b", mark: "#0d1016" },
};

/**
 * After ink painting and its seal: Black's land is ink wash, pale to dense; White's is paper with a
 * cinnabar tint, deepening to seal red where settled. The one near-monochrome look, meant also for
 * diagrams and print. The wash is dark enough, and the paper warm enough, to keep the two sides'
 * open land 26 apart; a paler wash put them 16.5 apart.
 */
export const sumi: Look = {
  name: "sumi",
  label: "Sumi",
  page: "#f3efe6",
  board: "#ebe5d8",
  front: { color: "#f8f5ee", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#1a1816" },
  muted: "#7a746a",
  B: { stone: "#151413", rim: "rgba(20,18,16,.75)", open: "#a39e94", settled: "#4f4c47", mark: "#f8f5ee" },
  W: { stone: "#fbf8f1", rim: "rgba(20,18,16,.6)", open: "#f7e0d3", settled: "#d5735a", mark: "#151413" },
};

/**
 * After risograph printing: two spot inks on off-white paper, teal for Black and sunflower for White,
 * stones printed in them too. The boldest look, and the most readable measured: the two sides' open
 * land is 43 apart and their settled land 100.
 */
export const riso: Look = {
  name: "riso",
  label: "Riso",
  page: "#f7f3ea",
  board: "#efe9dd",
  front: { color: "#fbf8f1", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#123c40" },
  muted: "#6c7a76",
  B: { stone: "#0f4b52", rim: "rgba(10,40,44,.8)", open: "#9fd8d2", settled: "#16808a", mark: "#fbf8f1" },
  W: { stone: "#fff6dc", rim: "rgba(120,80,0,.55)", open: "#ffe6a6", settled: "#f2a81c", mark: "#0f4b52" },
};

/**
 * After monochrome terminals: Black in green phosphor, White in amber, on black glass. The dark look
 * with personality, beside Night's plain one.
 */
export const phosphor: Look = {
  name: "phosphor",
  label: "Phosphor",
  page: "#07090a",
  board: "#0c100e",
  front: { color: "#07090a", width: 5 },
  rimWidth: 1.5,
  aim: { ghost: 0.6, ink: "#d8f5dc" },
  muted: "#6f8a76",
  B: { stone: "#0a0f0c", rim: "rgba(90,220,130,.8)", open: "#2f8a52", settled: "#173f28", mark: "#bff5cc" },
  W: { stone: "#ffd58a", rim: "rgba(0,0,0,.5)", open: "#b8862c", settled: "#5e4214", mark: "#0a0f0c" },
};

/**
 * Every look a player can choose. Slate and sand is the default (its two sides' land is farthest apart
 * of these looks), and Night, its dark twin, stands in for it on a dark screen until a viewer picks.
 */
export const LOOKS: readonly Look[] = [slate, wood, sumi, riso, night, phosphor];

/** The look a viewer who has not chosen one sees. */
export function defaultLook(dark: boolean): Look {
  return dark ? night : slate;
}

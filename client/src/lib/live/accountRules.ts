// What an account's username, email and password must be, as the server checks them (`valid_name`,
// `valid_email` and the password's length in server/src/auth.rs), so a form can say what's wrong at
// the field before it's sent. Each answers the problem in a few words, or null when there's none.
//
// When a problem is said depends on how far along the field is (`Stage`). Some are clear while
// typing, such as a space in a name, and are said at once. Others only once the field is left,
// such as a password still too short, so a field on its way to being right doesn't nag. An empty
// field is said only once the form is sent, so moving through the fields doesn't nag either.

/** How far along a field is: being typed in, left, or sent with its form. */
export type Stage = "typing" | "left" | "sent";

/** What's wrong with what's typed in a field at a stage, if anything. */
export type Problem = (value: string, stage: Stage) => string | null;

const NAME_CHARACTER = /^[A-Za-z0-9_-]$/;

export const nameProblem: Problem = (name, stage) => {
  if (name === "") return stage === "sent" ? "Enter a username" : null;
  const characters = [...name];
  if (characters.some((c) => !NAME_CHARACTER.test(c))) {
    return characters.some((c) => /\s/.test(c)) ? "No spaces: letters, digits, - or _" : "Only letters, digits, - or _";
  }
  if (characters.length > 20) return "At most 20 characters";
  if (stage !== "typing" && characters.length < 2) return "At least 2 characters";
  return null;
};

export const emailProblem: Problem = (email, stage) => {
  if (email === "") return stage === "sent" ? "Enter your email address" : null;
  // Measured as the server measures it, in UTF-8 bytes.
  if (new TextEncoder().encode(email).length > 254) return "At most 254 characters";
  const at = email.indexOf("@");
  const looksRight = at > 0 && email.slice(at + 1).includes(".");
  return stage !== "typing" && !looksRight ? "That doesn't look like an email address" : null;
};

/** A new account's password. */
export const passwordProblem: Problem = (password, stage) => {
  if (password === "") return stage === "sent" ? "Enter a password" : null;
  const length = [...password].length;
  if (length > 128) return "At most 128 characters";
  return stage !== "typing" && length < 8 ? "At least 8 characters" : null;
};

/** A field that only has to be filled in, such as the password when logging in: `what` names it. */
export function filledIn(what: string): Problem {
  return (value, stage) => (stage === "sent" && value === "" ? `Enter your ${what}` : null);
}

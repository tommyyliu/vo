// An account's rules, said at the field (./accountRules.ts).

import { describe, expect, it } from "vitest";
import { emailProblem, filledIn, nameProblem, passwordProblem } from "./accountRules";

describe("nameProblem", () => {
  it("takes 2 to 20 letters, digits, - and _", () => {
    expect(nameProblem("ab", "sent")).toBeNull();
    expect(nameProblem("Tommy_Liu-2", "sent")).toBeNull();
    expect(nameProblem("a".repeat(20), "sent")).toBeNull();
  });

  it("says at once what a name can't have", () => {
    expect(nameProblem("tommy liu", "typing")).toBe("No spaces: letters, digits, - or _");
    expect(nameProblem("tommy!", "typing")).toBe("Only letters, digits, - or _");
    expect(nameProblem("é", "typing")).toBe("Only letters, digits, - or _");
    expect(nameProblem("a".repeat(21), "typing")).toBe("At most 20 characters");
  });

  it("says a name is too short only once it's left", () => {
    expect(nameProblem("a", "typing")).toBeNull();
    expect(nameProblem("a", "left")).toBe("At least 2 characters");
  });

  it("says an empty name only once the form is sent", () => {
    expect(nameProblem("", "left")).toBeNull();
    expect(nameProblem("", "sent")).toBe("Enter a username");
  });
});

describe("emailProblem", () => {
  it("says an address doesn't look like one only once it's left", () => {
    expect(emailProblem("tommy@", "typing")).toBeNull();
    expect(emailProblem("tommy@", "left")).toBe("That doesn't look like an email address");
    expect(emailProblem("@example.com", "left")).toBe("That doesn't look like an email address");
    expect(emailProblem("tommy@example.com", "sent")).toBeNull();
  });

  it("measures an address in bytes, as the server does", () => {
    const domain = "@example.com";
    expect(emailProblem("a".repeat(254 - domain.length) + domain, "typing")).toBeNull();
    expect(emailProblem("é".repeat(122) + domain, "typing"), "244 bytes and the domain's 12").toBe("At most 254 characters");
  });

  it("says an empty address only once the form is sent", () => {
    expect(emailProblem("", "left")).toBeNull();
    expect(emailProblem("", "sent")).toBe("Enter your email address");
  });
});

describe("passwordProblem", () => {
  it("says a password is too short only once it's left, and too long at once", () => {
    expect(passwordProblem("short", "typing")).toBeNull();
    expect(passwordProblem("short", "left")).toBe("At least 8 characters");
    expect(passwordProblem("a long password", "sent")).toBeNull();
    expect(passwordProblem("x".repeat(129), "typing")).toBe("At most 128 characters");
  });

  it("says an empty password only once the form is sent", () => {
    expect(passwordProblem("", "left")).toBeNull();
    expect(passwordProblem("", "sent")).toBe("Enter a password");
  });
});

describe("filledIn", () => {
  it("says only that the field is empty, once the form is sent", () => {
    const password = filledIn("password");
    expect(password("", "left")).toBeNull();
    expect(password("", "sent")).toBe("Enter your password");
    expect(password("x", "sent")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { afterSigningIn, signInLink } from "./signingIn";

const at = (path: string) => new URL(path, "https://playvo.example");

describe("signInLink", () => {
  it("carries the page it was followed from", () => {
    expect(signInLink("/login", at("/c/abc?x=1#top"))).toBe("/login?next=%2Fc%2Fabc%3Fx%3D1%23top");
  });

  it("carries nothing from the front page", () => {
    expect(signInLink("/signup", at("/"))).toBe("/signup");
  });

  it("keeps the page to come back to from one sign-in page to the other", () => {
    expect(signInLink("/signup", at("/login?next=%2Fladder"))).toBe("/signup?next=%2Fladder");
    expect(signInLink("/login", at("/signup"))).toBe("/login");
  });
});

describe("afterSigningIn", () => {
  it("goes back to a page on this site", () => {
    expect(afterSigningIn(at("/login?next=%2Fc%2Fabc%3Fx%3D1"))).toBe("/c/abc?x=1");
  });

  it("goes to the front page with no next, or one elsewhere", () => {
    expect(afterSigningIn(at("/login"))).toBe("/");
    for (const elsewhere of ["//evil.example/x", "https://evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      expect(afterSigningIn(at(`/login?next=${encodeURIComponent(elsewhere)}`))).toBe("/");
    }
  });

  it("doesn't go back to a sign-in page", () => {
    expect(afterSigningIn(at("/signup?next=%2Flogin"))).toBe("/");
  });
});

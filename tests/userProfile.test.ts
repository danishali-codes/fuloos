import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_AVATAR_ACCENT,
  MAX_BIO_LEN,
  MAX_DISPLAY_NAME_LEN,
  isValidAvatarUrl,
  loadLocalProfile,
  normalizeAccent,
  normalizeUserProfile,
  resolveProfileDisplay,
  saveLocalProfile,
} from "../src/userProfile.ts";

test("isValidAvatarUrl accepts safe image data URLs and https URLs, rejects unsafe schemes", () => {
  assert.equal(isValidAvatarUrl("data:image/webp;base64,UklGRh4AAABXRUJQ"), true);
  assert.equal(isValidAvatarUrl("data:image/jpeg;base64,/9j/4AAQSkZJRg=="), true);
  assert.equal(isValidAvatarUrl("https://lh3.googleusercontent.com/a/photo"), true);

  assert.equal(isValidAvatarUrl("javascript:alert(1)"), false);
  assert.equal(isValidAvatarUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isValidAvatarUrl("data:text/html;base64,PGgxPg=="), false);
  assert.equal(isValidAvatarUrl(""), false);
  assert.equal(isValidAvatarUrl(null), false);
});

test("normalizeUserProfile trims and clamps fields safely", () => {
  const longName = "A".repeat(MAX_DISPLAY_NAME_LEN + 20);
  const longBio = "B".repeat(MAX_BIO_LEN + 20);
  const normalized = normalizeUserProfile({
    display_name: `  ${longName}  `,
    bio: `  ${longBio}  `,
    avatar_data: "javascript:evil()",
    avatar_accent: "#22C58B",
  });
  assert.equal(normalized.display_name.length, MAX_DISPLAY_NAME_LEN);
  assert.equal(normalized.bio.length, MAX_BIO_LEN);
  assert.equal(normalized.avatar_data, null);
  assert.equal(normalized.avatar_accent, "#22c58b");
  assert.equal(normalizeAccent("not-a-hex"), DEFAULT_AVATAR_ACCENT);
});

test("resolveProfileDisplay prioritizes custom profile over email fallback and computes initials", () => {
  const custom = resolveProfileDisplay({
    profile: {
      display_name: "Danish Ali",
      bio: "Dubai · AED",
      avatar_data: "data:image/webp;base64,AAAA",
      avatar_accent: "#6d5bd0",
    },
    sessionUser: { email: "danish@example.com" },
    demo: false,
  });
  assert.equal(custom.displayName, "Danish Ali");
  assert.equal(custom.firstName, "Danish");
  assert.equal(custom.initials, "DA");
  assert.equal(custom.subtitle, "Dubai · AED");
  assert.equal(custom.avatarUrl, "data:image/webp;base64,AAAA");
  assert.equal(custom.accent, "#6d5bd0");

  const fallback = resolveProfileDisplay({
    profile: null,
    sessionUser: { email: "sara.khan@example.com" },
    demo: false,
  });
  assert.equal(fallback.displayName, "Sara Khan");
  assert.equal(fallback.firstName, "Sara");
  assert.equal(fallback.initials, "SK");
  assert.equal(fallback.avatarUrl, null);
});

test("loadLocalProfile and saveLocalProfile round-trip cleanly", () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  saveLocalProfile(
    "user-123",
    {
      display_name: "Nadia",
      bio: "Personal",
      avatar_data: "https://example.com/p.jpg",
      avatar_accent: "#2f6f8f",
    },
    mockStorage,
  );
  const loaded = loadLocalProfile("user-123", mockStorage);
  assert.deepEqual(loaded, {
    display_name: "Nadia",
    bio: "Personal",
    avatar_data: "https://example.com/p.jpg",
    avatar_accent: "#2f6f8f",
  });
});

export interface UserProfile {
  display_name: string;
  bio: string;
  avatar_data: string | null;
  avatar_accent: string;
}

export const AVATAR_ACCENTS = [
  "#147a56", // Emerald
  "#22c58b", // Arc Mint
  "#2f6f8f", // Ocean
  "#6d5bd0", // Iris
  "#c26b2d", // Amber
  "#b84a62", // Rose
] as const;

export const DEFAULT_AVATAR_ACCENT = AVATAR_ACCENTS[0];
export const MAX_DISPLAY_NAME_LEN = 60;
export const MAX_BIO_LEN = 90;
export const MAX_AVATAR_DATA_LEN = 140_000;

export const emptyUserProfile: UserProfile = {
  display_name: "",
  bio: "",
  avatar_data: null,
  avatar_accent: DEFAULT_AVATAR_ACCENT,
};

const STORAGE_PREFIX = "fuloos.profile.v1.";

export function isValidAvatarUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_DATA_LEN) return false;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeAccent(raw: unknown): string {
  if (typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return DEFAULT_AVATAR_ACCENT;
}

export function normalizeUserProfile(
  raw: Partial<UserProfile> | null | undefined,
): UserProfile {
  const displayName =
    typeof raw?.display_name === "string"
      ? raw.display_name.trim().slice(0, MAX_DISPLAY_NAME_LEN)
      : "";
  const bio =
    typeof raw?.bio === "string" ? raw.bio.trim().slice(0, MAX_BIO_LEN) : "";
  const avatarData = isValidAvatarUrl(raw?.avatar_data)
    ? raw!.avatar_data.trim()
    : null;
  const avatarAccent = normalizeAccent(raw?.avatar_accent);
  return {
    display_name: displayName,
    bio,
    avatar_data: avatarData,
    avatar_accent: avatarAccent,
  };
}

export function profileStorageKey(ownerKey: string): string {
  return `${STORAGE_PREFIX}${ownerKey || "demo"}`;
}

export function loadLocalProfile(
  ownerKey: string,
  storage: Pick<Storage, "getItem"> | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): UserProfile | null {
  try {
    const raw = storage?.getItem(profileStorageKey(ownerKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return normalizeUserProfile(parsed);
  } catch {
    return null;
  }
}

export function saveLocalProfile(
  ownerKey: string,
  profile: UserProfile,
  storage: Pick<Storage, "setItem"> | undefined =
    typeof localStorage !== "undefined" ? localStorage : undefined,
): void {
  try {
    storage?.setItem(
      profileStorageKey(ownerKey),
      JSON.stringify(normalizeUserProfile(profile)),
    );
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

export interface ProfileDisplayInfo {
  displayName: string;
  firstName: string;
  initials: string;
  subtitle: string;
  avatarUrl: string | null;
  accent: string;
}

export function resolveProfileDisplay(options: {
  profile?: Partial<UserProfile> | null;
  sessionUser?: {
    email?: string;
    displayName?: string;
    bio?: string;
    avatarUrl?: string;
    avatarAccent?: string;
  } | null;
  demo?: boolean;
  demoLabel?: string;
  personalLabel?: string;
  demoSubtitle?: string;
}): ProfileDisplayInfo {
  const {
    profile,
    sessionUser,
    demo = false,
    demoLabel = "Demo Account",
    personalLabel = "Personal workspace",
    demoSubtitle = "Sample workspace",
  } = options;

  const customName =
    profile?.display_name?.trim() || sessionUser?.displayName?.trim() || "";

  let displayName = customName;
  if (!displayName) {
    if (demo) {
      displayName = demoLabel;
    } else if (sessionUser?.email) {
      const localPart = sessionUser.email.split("@")[0] ?? "Fuloos";
      displayName = localPart
        .replace(/[._-]+/g, " ")
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase());
    } else {
      displayName = "Fuloos";
    }
  }

  const parts = displayName.split(/\s+/).filter(Boolean);
  const firstName = parts[0] || displayName || "Friend";
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : displayName.slice(0, 2).toUpperCase() || "FL";

  const customBio = profile?.bio?.trim() || sessionUser?.bio?.trim() || "";
  const subtitle =
    customBio || (demo ? demoSubtitle : personalLabel);

  const avatarUrl = isValidAvatarUrl(profile?.avatar_data)
    ? profile!.avatar_data.trim()
    : isValidAvatarUrl(sessionUser?.avatarUrl)
      ? sessionUser!.avatarUrl.trim()
      : null;

  const accent = normalizeAccent(
    profile?.avatar_accent || sessionUser?.avatarAccent,
  );

  return {
    displayName,
    firstName,
    initials,
    subtitle,
    avatarUrl,
    accent,
  };
}

/**
 * Center-crops an uploaded image File into a crisp square 256×256 WebP/JPEG data URL
 * small enough for fast database & localStorage sync without bloating payloads.
 */
export async function processAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (PNG, JPG, or WebP).");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("Image must be smaller than 12 MB.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image file."));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas image processing is unavailable.");

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, ((img.naturalWidth || img.width) - side) / 2);
    const sy = Math.max(0, ((img.naturalHeight || img.height) - side) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    // Prefer WebP for crisp quality at ~8–15 KB; fall back to JPEG where WebP encoding isn't supported.
    let encoded = canvas.toDataURL("image/webp", 0.82);
    if (!encoded.startsWith("data:image/webp")) {
      encoded = canvas.toDataURL("image/jpeg", 0.82);
    }
    if (encoded.length > MAX_AVATAR_DATA_LEN) {
      encoded = canvas.toDataURL("image/jpeg", 0.68);
    }
    if (!isValidAvatarUrl(encoded)) {
      throw new Error("Compressed photo is still too large. Try a smaller image.");
    }
    return encoded;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

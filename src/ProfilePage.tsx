import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Globe2,
  LogOut,
  Mail,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import type { Session } from "./client";
import { errorMessage, reportingCurrency, type Ledger } from "./domain";
import { translateText as uiText } from "./i18n";
import { UserAvatar } from "./UserAvatar";
import {
  AVATAR_ACCENTS,
  MAX_BIO_LEN,
  MAX_DISPLAY_NAME_LEN,
  normalizeUserProfile,
  processAvatarFile,
  resolveProfileDisplay,
  type UserProfile,
} from "./userProfile";

export function ProfilePage({
  profile,
  session,
  demo,
  ledger,
  mobile = false,
  onSaveProfile,
  onOpenSettings,
  onSignOut,
  onBack,
}: {
  profile: UserProfile;
  session: Session | null;
  demo: boolean;
  ledger: Ledger;
  mobile?: boolean;
  onSaveProfile: (
    next: UserProfile,
  ) => Promise<{ profile: UserProfile; syncedAvatar: boolean }>;
  onOpenSettings: () => void;
  onSignOut: () => void;
  onBack?: () => void;
}) {
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [avatarData, setAvatarData] = useState<string | null>(
    profile.avatar_data,
  );
  const [avatarAccent, setAvatarAccent] = useState(profile.avatar_accent);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayName(profile.display_name);
    setBio(profile.bio);
    setAvatarData(profile.avatar_data);
    setAvatarAccent(profile.avatar_accent);
  }, [
    profile.display_name,
    profile.bio,
    profile.avatar_data,
    profile.avatar_accent,
  ]);

  const preview = resolveProfileDisplay({
    profile: {
      display_name: displayName,
      bio,
      avatar_data: avatarData,
      avatar_accent: avatarAccent,
    },
    sessionUser: session?.user,
    demo,
  });

  const isDirty =
    displayName.trim() !== profile.display_name ||
    bio.trim() !== profile.bio ||
    avatarData !== profile.avatar_data ||
    avatarAccent !== profile.avatar_accent;

  const repCurr = reportingCurrency(ledger);
  const email = demo ? uiText("Demo workspace") : session?.user.email ?? "—";
  const googleAvatar =
    session?.user.avatarUrl &&
    /^https?:\/\//i.test(session.user.avatarUrl) &&
    session.user.avatarUrl !== avatarData
      ? session.user.avatarUrl
      : null;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    setUploading(true);
    try {
      const encoded = await processAvatarFile(file);
      setAvatarData(encoded);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = normalizeUserProfile({
        display_name: displayName,
        bio,
        avatar_data: avatarData,
        avatar_accent: avatarAccent,
      });
      const result = await onSaveProfile(next);
      if (demo) {
        setNotice(uiText("Profile updated in your demo workspace."));
      } else if (next.avatar_data && !result.syncedAvatar) {
        setNotice(
          uiText(
            "Display name synced across devices. Photo saved on this device (apply the user profile migration to sync photos across devices).",
          ),
        );
      } else {
        setNotice(uiText("Profile saved."));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <div className={`profile-page ${mobile ? "is-mobile" : ""}`}>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice profile-notice" role="status">
          <CheckCircle2 size={15} />
          <span>{notice}</span>
        </div>
      )}

      <div className="profile-grid">
        {/* Identity & Photo Card */}
        <form className="panel profile-card" onSubmit={(e) => void handleSubmit(e)}>
          <div className="profile-hero">
            <div className="profile-avatar-wrap">
              <UserAvatar
                avatarUrl={preview.avatarUrl}
                initials={preview.initials}
                accent={preview.accent}
                size={88}
                alt={preview.displayName}
                className="profile-hero-avatar"
              />
              <button
                type="button"
                className="profile-avatar-fab"
                aria-label={uiText("Upload profile photo")}
                title={uiText("Upload profile photo")}
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Camera size={15} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                style={{ display: "none" }}
                onChange={(e) => void handleFileChange(e)}
              />
            </div>

            <div className="profile-hero-meta">
              <h2>{preview.displayName}</h2>
              <p className="muted">{preview.subtitle}</p>
              <div className="profile-photo-actions">
                <button
                  type="button"
                  className="secondary profile-mini-btn"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={14} />
                  {uploading
                    ? uiText("Processing…")
                    : avatarData
                      ? uiText("Change photo")
                      : uiText("Upload photo")}
                </button>
                {avatarData && (
                  <button
                    type="button"
                    className="secondary profile-mini-btn is-muted"
                    onClick={() => {
                      setAvatarData(null);
                      setNotice("");
                    }}
                  >
                    <Trash2 size={14} />
                    {uiText("Remove")}
                  </button>
                )}
                {googleAvatar && (
                  <button
                    type="button"
                    className="secondary profile-mini-btn"
                    onClick={() => setAvatarData(googleAvatar)}
                  >
                    <Sparkles size={14} />
                    {uiText("Use Google photo")}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="profile-accent-row">
            <span className="profile-field-label">
              {uiText("Monogram accent")}
            </span>
            <div className="profile-swatches" role="radiogroup" aria-label={uiText("Monogram accent")}>
              {AVATAR_ACCENTS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  role="radio"
                  aria-checked={avatarAccent === hex}
                  aria-label={hex}
                  className={`profile-swatch ${avatarAccent === hex ? "is-active" : ""}`}
                  style={{ background: hex }}
                  onClick={() => setAvatarAccent(hex)}
                >
                  {avatarAccent === hex && <Check size={12} color="#ffffff" />}
                </button>
              ))}
            </div>
          </div>

          <div className="profile-fields">
            <label className="profile-label">
              <span className="profile-label-row">
                <span>{uiText("Display name")}</span>
                <small className="muted">
                  {displayName.trim().length}/{MAX_DISPLAY_NAME_LEN}
                </small>
              </span>
              <input
                type="text"
                maxLength={MAX_DISPLAY_NAME_LEN}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={uiText("e.g. Danish Ali")}
                autoComplete="name"
              />
              <small className="muted">
                {uiText("Shown in your greeting on Home and in your workspace sidebar.")}
              </small>
            </label>

            <label className="profile-label">
              <span className="profile-label-row">
                <span>{uiText("Bio or workspace label")}</span>
                <small className="muted">
                  {bio.trim().length}/{MAX_BIO_LEN}
                </small>
              </span>
              <input
                type="text"
                maxLength={MAX_BIO_LEN}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={uiText("e.g. Personal Ledger · Dubai")}
              />
            </label>
          </div>

          <div className="profile-form-footer">
            <button
              type="submit"
              className="primary"
              disabled={busy || uploading || !isDirty}
            >
              <Check size={16} />
              {busy ? uiText("Saving…") : uiText("Save profile")}
            </button>
            {isDirty && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setDisplayName(profile.display_name);
                  setBio(profile.bio);
                  setAvatarData(profile.avatar_data);
                  setAvatarAccent(profile.avatar_accent);
                  setError("");
                  setNotice("");
                }}
              >
                {uiText("Reset")}
              </button>
            )}
          </div>
        </form>

        {/* Account Info & Quick Links */}
        <div className="profile-side-col">
          <div className="panel profile-card">
            <h3 className="profile-section-title">
              <User size={16} />
              {uiText("Account overview")}
            </h3>
            <div className="profile-info-list">
              <div className="profile-info-row">
                <span className="profile-info-key">
                  <Mail size={14} />
                  {uiText("Email")}
                </span>
                <strong className="profile-info-val">{email}</strong>
              </div>
              <div className="profile-info-row">
                <span className="profile-info-key">
                  <Shield size={14} />
                  {uiText("Status")}
                </span>
                <span className="profile-pill">
                  {demo
                    ? uiText("Demo mode")
                    : session?.user.verified === false
                      ? uiText("Unverified")
                      : uiText("Verified")}
                </span>
              </div>
              <div className="profile-info-row">
                <span className="profile-info-key">
                  <Globe2 size={14} />
                  {uiText("Reporting currency")}
                </span>
                <strong className="profile-info-val m-num">{repCurr}</strong>
              </div>
            </div>

            <div className="profile-stats-grid">
              <div className="profile-stat-box">
                <strong className="m-num">{ledger.accounts.length}</strong>
                <span>{uiText("Accounts")}</span>
              </div>
              <div className="profile-stat-box">
                <strong className="m-num">{ledger.transactions.length}</strong>
                <span>{uiText("Transactions")}</span>
              </div>
              <div className="profile-stat-box">
                <strong className="m-num">{(ledger.budgets ?? []).length}</strong>
                <span>{uiText("Budgets")}</span>
              </div>
              <div className="profile-stat-box">
                <strong className="m-num">{(ledger.goals ?? []).length}</strong>
                <span>{uiText("Goals")}</span>
              </div>
            </div>
          </div>

          <div className="panel profile-card">
            <h3 className="profile-section-title">
              <SettingsIcon size={16} />
              {uiText("Security & preferences")}
            </h3>
            <p className="muted small" style={{ marginBottom: 14 }}>
              {uiText(
                "Manage password, email, two-factor authentication, reporting currency, notifications, and backups.",
              )}
            </p>
            <div className="profile-quick-actions">
              <button
                type="button"
                className="secondary"
                onClick={onOpenSettings}
              >
                <SettingsIcon size={15} />
                {uiText("Open Settings & Security")}
              </button>
              <button
                type="button"
                className="secondary danger-outline"
                onClick={onSignOut}
              >
                <LogOut size={15} />
                {demo ? uiText("Exit Demo") : uiText("Sign Out")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (!mobile) return content;

  return (
    <div className="m-subpage-wrap">
      <div className="m-subpage-bar">
        <div className="m-subpage-left">
          <button
            type="button"
            className="m-icon-circle"
            aria-label={uiText("Back")}
            onClick={onBack}
          >
            <ArrowLeft size={17} className="rtl-flip" />
          </button>
          <h1 className="m-page-title" style={{ fontSize: 18 }}>
            {uiText("Profile")}
          </h1>
        </div>
      </div>
      <div className="m-subpage-body">{content}</div>
    </div>
  );
}

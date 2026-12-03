import {
  AlertCircle,
  BarChart3,
  ChevronRight,
  Fingerprint,
  Globe,
  Globe2,
  Landmark,
  LogOut,
  MessageSquareText,
  Moon,
  PiggyBank,
  Repeat,
  Settings as SettingsIcon,
  Sun,
  Tags,
  Target,
  Upload,
  Wallet,
  Wand2,
} from "lucide-react";
import type { AppLockConfig } from "../appLock";
import type { Session } from "../client";
import { money, reportingCurrency, type Ledger } from "../domain";
import { translateText as uiText, useLocale } from "../i18n";
import type { SmsAccountLink } from "../mobile/smsLinks";
import { UserAvatar } from "../UserAvatar";
import { resolveProfileDisplay, type UserProfile } from "../userProfile";
import { useThemeMode } from "./useThemeMode";

export function MobileMore({
  ledger,
  session,
  userProfile,
  demo,
  online,
  hidden,
  lockConfig,
  pendingAlertCount,
  unparsedSmsCount = 0,
  estimatedCount = 0,
  smsLinks,
  onNavigate,
  onOpenSmsReview,
  onOpenUnparsedSms,
  onOpenConfirmAmounts,
  onOpenRules,
  onOpenImport,
  onOpenSettings,
  onSignOut,
}: {
  ledger: Ledger;
  session: Session | null;
  userProfile?: UserProfile | null;
  demo: boolean;
  online: boolean;
  hidden: boolean;
  lockConfig: AppLockConfig | null;
  pendingAlertCount: number;
  unparsedSmsCount?: number;
  estimatedCount?: number;
  smsLinks: SmsAccountLink[];
  onNavigate: (page: string) => void;
  onOpenSmsReview: () => void;
  onOpenUnparsedSms?: () => void;
  onOpenConfirmAmounts?: (txId?: string) => void;
  onOpenRules: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
}) {
  const { locale, toggleLocale } = useLocale();
  const { theme, toggleTheme } = useThemeMode();
  const repCurr = reportingCurrency(ledger);

  const email = demo ? uiText("Demo workspace") : session?.user.email ?? "Fuloos";
  const profileDisplay = resolveProfileDisplay({
    profile: userProfile,
    sessionUser: session?.user,
    demo,
    demoLabel: uiText("Demo Account"),
    demoSubtitle: email,
    personalLabel: email,
  });

  const activeSmsLinks = smsLinks.filter((l) => l.enabled).length;
  const budgetsCount = (ledger.budgets ?? []).length;
  const recurringCount = (ledger.recurring ?? []).filter(
    (r) => r.status === "active",
  ).length;
  const goalsSaved = (ledger.goals ?? []).reduce(
    (s, g) => s + g.current_amount,
    0,
  );

  return (
    <div className="m-page">
      <div className="m-page-head">
        <h1 className="m-page-title">{uiText("More")}</h1>
        <span
          className="m-mini-tag"
          style={
            !demo && !online
              ? { background: "var(--m-exp-soft)", color: "var(--m-exp)" }
              : undefined
          }
        >
          {demo ? uiText("Demo") : online ? uiText("Synced") : uiText("Offline")}
        </span>
      </div>

      {/* Profile Header Card */}
      <button
        type="button"
        className="m-card m-profile-card-btn"
        onClick={() => onNavigate("Profile")}
      >
        <UserAvatar
          avatarUrl={profileDisplay.avatarUrl}
          initials={profileDisplay.initials}
          accent={profileDisplay.accent}
          size={44}
          alt={profileDisplay.displayName}
          className="m-avatar"
        />
        <div style={{ flex: 1, minWidth: 0, textAlign: "start" }}>
          <div style={{ fontSize: 15, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {profileDisplay.displayName}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--m-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {profileDisplay.subtitle}
          </div>
        </div>
        <span className="m-pref-right" style={{ flexShrink: 0 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--m-accent)" }}>
            {uiText("Edit")}
          </span>
          <ChevronRight size={15} className="rtl-flip" />
        </span>
      </button>

      {/* Workspace Grouped Section */}
      <div className="m-list-card">
        <button type="button" className="m-pref-row" onClick={onOpenSmsReview}>
          <span className="m-pref-left">
            <MessageSquareText size={16} style={{ color: "var(--m-accent)" }} />
            <span>{uiText("SMS Inbox & Auto-Capture")}</span>
          </span>
          <span className="m-pref-right">
            {pendingAlertCount > 0 ? (
              <span
                className="m-mini-tag"
                style={{ background: "var(--m-warn-soft)", color: "var(--m-warn)" }}
              >
                {pendingAlertCount} {uiText("pending")}
              </span>
            ) : (
              <span>
                {activeSmsLinks > 0 ? `${activeSmsLinks} ${uiText("linked")}` : uiText("Set up")}
              </span>
            )}
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        {onOpenUnparsedSms && (
          <button
            type="button"
            className="m-pref-row"
            onClick={onOpenUnparsedSms}
          >
            <span className="m-pref-left">
              <AlertCircle size={16} />
              <span>{uiText("Unparsed SMS")}</span>
            </span>
            <span className="m-pref-right">
              {unparsedSmsCount > 0 ? (
                <span
                  className="m-mini-tag"
                  style={{ background: "var(--m-warn-soft)", color: "var(--m-warn)" }}
                >
                  {unparsedSmsCount}
                </span>
              ) : (
                <span>0</span>
              )}
              <ChevronRight size={15} className="rtl-flip" />
            </span>
          </button>
        )}

        {onOpenConfirmAmounts && (
          <button
            type="button"
            className="m-pref-row"
            onClick={() => onOpenConfirmAmounts()}
          >
            <span className="m-pref-left">
              <Globe2 size={16} />
              <span>{uiText("Confirm Foreign Amounts")}</span>
            </span>
            <span className="m-pref-right">
              {estimatedCount > 0 ? (
                <span
                  className="m-mini-tag"
                  style={{ background: "var(--m-trf-soft)", color: "var(--m-trf)" }}
                >
                  {estimatedCount} {uiText("pending")}
                </span>
              ) : (
                <span>{uiText("All set")}</span>
              )}
              <ChevronRight size={15} className="rtl-flip" />
            </span>
          </button>
        )}

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Accounts")}
        >
          <span className="m-pref-left">
            <Wallet size={16} />
            <span>{uiText("Accounts & Cards")}</span>
          </span>
          <span className="m-pref-right m-num">
            <span>{ledger.accounts.length}</span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Budgets")}
        >
          <span className="m-pref-left">
            <PiggyBank size={16} />
            <span>{uiText("Budgets")}</span>
          </span>
          <span className="m-pref-right m-num">
            <span>{budgetsCount}</span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={() => onNavigate("Reports")}>
          <span className="m-pref-left"><BarChart3 size={16} />{uiText("Reports")}</span>
          <ChevronRight size={15} className="rtl-flip" />
        </button>

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Recurring")}
        >
          <span className="m-pref-left">
            <Repeat size={16} />
            <span>{uiText("Recurring & Bills")}</span>
          </span>
          <span className="m-pref-right m-num">
            <span>{recurringCount}</span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Goals")}
        >
          <span className="m-pref-left">
            <Target size={16} />
            <span>{uiText("Savings Goals")}</span>
          </span>
          <span className="m-pref-right m-num">
            <span>
              {goalsSaved > 0 ? (hidden ? "••••" : money(goalsSaved, repCurr)) : "—"}
            </span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Net Worth")}
        >
          <span className="m-pref-left">
            <Landmark size={16} />
            <span>{uiText("Net Worth & Assets")}</span>
          </span>
          <span className="m-pref-right">
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button
          type="button"
          className="m-pref-row"
          onClick={() => onNavigate("Categories")}
        >
          <span className="m-pref-left">
            <Tags size={16} />
            <span>{uiText("Categories")}</span>
          </span>
          <span className="m-pref-right m-num">
            <span>{ledger.categories.length}</span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={onOpenRules}>
          <span className="m-pref-left">
            <Wand2 size={16} />
            <span>{uiText("Auto-Categorisation Rules")}</span>
          </span>
          <span className="m-pref-right">
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>
      </div>

      {/* Preferences & Tools Section */}
      <div className="m-list-card">
        <button type="button" className="m-pref-row" onClick={toggleTheme}>
          <span className="m-pref-left">
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            <span>{uiText("OLED Dark Appearance")}</span>
          </span>
          <span className={`m-switch ${theme === "dark" ? "is-on" : ""}`}>
            <span className="m-switch-knob" />
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={toggleLocale}>
          <span className="m-pref-left">
            <Globe size={16} />
            <span>{uiText("Language")}</span>
          </span>
          <span style={{ color: "var(--m-accent)", fontWeight: 800, fontSize: 12.5 }}>
            {locale === "ar" ? "العربية" : "English"}
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={onOpenSettings}>
          <span className="m-pref-left">
            <Fingerprint size={16} />
            <span>{uiText("App Lock & Security")}</span>
          </span>
          <span className="m-pref-right">
            <span>{lockConfig ? uiText("On") : uiText("Off")}</span>
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={onOpenImport}>
          <span className="m-pref-left">
            <Upload size={16} />
            <span>{uiText("Import CSV Statement")}</span>
          </span>
          <span className="m-pref-right">
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button type="button" className="m-pref-row" onClick={onOpenSettings}>
          <span className="m-pref-left">
            <SettingsIcon size={16} />
            <span>{uiText("Settings, Backup & Household")}</span>
          </span>
          <span className="m-pref-right">
            <ChevronRight size={15} className="rtl-flip" />
          </span>
        </button>

        <button
          type="button"
          className="m-pref-row is-danger"
          onClick={onSignOut}
        >
          <span className="m-pref-left">
            <LogOut size={16} />
            <span>{uiText("Sign Out")}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

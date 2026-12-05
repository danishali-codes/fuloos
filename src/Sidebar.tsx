import {
  Inbox,
  Landmark,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  ReceiptText,
  Repeat,
  Settings as SettingsIcon,
  Tags,
  Target,
  Wallet,
} from "lucide-react";
import { backend, type Session } from "./client";
import { emptyLedger, type Ledger } from "./domain";
import { useLocale } from "./i18n";
import { webPageLabelKey } from "./AppHeader";
import { UserAvatar } from "./UserAvatar";
import { resolveProfileDisplay, type UserProfile } from "./userProfile";

const NAV_GROUPS = [
  { label: "workspace.label", items: [
    { name: "Overview", icon: LayoutDashboard },
    { name: "Transactions", icon: ReceiptText },
    { name: "Accounts", icon: Wallet },
    { name: "Reports", icon: LayoutDashboard },
    { name: "Inbox", icon: Inbox },
  ] },
  { label: "web.planning", items: [
    { name: "Budgets", icon: PiggyBank },
    { name: "Recurring", icon: Repeat },
    { name: "Goals", icon: Target },
    { name: "Net Worth", icon: Landmark },
    { name: "Categories", icon: Tags },
  ] },
] as const;

export function Sidebar({
  page,
  demo,
  session,
  userProfile,
  inboxCount = 0,
  onNavigate,
  onOpenSettings,
  onSignOutDemo,
}: {
  page: string;
  demo: boolean;
  session: Session | null;
  userProfile?: UserProfile | null;
  inboxCount?: number;
  onNavigate: (page: string) => void;
  onOpenSettings: () => void;
  onSignOutDemo: (empty: Ledger) => void;
}) {
  const { t } = useLocale();
  const display = resolveProfileDisplay({
    profile: userProfile,
    sessionUser: session?.user,
    demo,
    demoLabel: t("workspace.demo"),
    demoSubtitle: t("workspace.demoSubtitle"),
    personalLabel: t("workspace.personal"),
  });
  return (
    <aside className="sidebar">
      <a
        className="brand"
        href="#"
        onClick={(e) => {
          e.preventDefault();
          onNavigate("Overview");
        }}
      >
        <span className="brand-icon">
          <img src="/icons/icon.svg" alt="" width={23} height={23} />
        </span>
        {t("brand.name")}<span className="brand-dot">.</span>
      </a>
      <nav aria-label={t("web.navigation")}>
        {NAV_GROUPS.map(({ label, items }) => (
          <div className="web-sidebar-group" key={label}>
            <div className="workspace-label">{t(label)}</div>
            {items.map(({ name, icon: Icon }) => (
              <button
                type="button"
                className={`nav-item ${page === name ? "active" : ""}`}
                aria-current={page === name ? "page" : undefined}
                key={name}
                onClick={() => onNavigate(name)}
              >
                <Icon size={18} aria-hidden />
                {t(webPageLabelKey(name))}
                {name === "Inbox" && inboxCount > 0 && (
                  <span className="web-nav-badge">{inboxCount}</span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className={`profile ${page === "Profile" ? "is-active" : ""}`}>
        <button
          type="button"
          className="profile-trigger"
          aria-label={t("nav.Profile")}
          title={t("nav.Profile")}
          onClick={() => onNavigate("Profile")}
        >
          <UserAvatar
            avatarUrl={display.avatarUrl}
            initials={display.initials}
            accent={display.accent}
            size={36}
            alt={display.displayName}
            className="avatar"
          />
          <div className="profile-meta">
            <b>{display.displayName}</b>
            <small>{display.subtitle}</small>
          </div>
        </button>
        <button
          className="icon-button"
          aria-label={t("common.settings")}
          title={t("common.settings")}
          onClick={onOpenSettings}
        >
          <SettingsIcon size={18} />
        </button>
        <button
          className="icon-button"
          aria-label={t("common.signOut")}
          title={t("common.signOut")}
          onClick={async () => {
            if (demo) {
              onSignOutDemo(emptyLedger);
            } else {
              backend?.signOut();
            }
          }}
        >
          <LogOut size={18} />
        </button>
      </div>
    </aside>
  );
}

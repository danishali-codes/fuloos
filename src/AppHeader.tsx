import { ArrowRight, Plus, Settings as SettingsIcon } from "lucide-react";
import type { Session } from "./client";
import { today } from "./domain";
import { useLocale, type TranslationKey } from "./i18n";
import { LanguageToggle } from "./LanguageToggle";
import { PeriodPicker } from "./PeriodPicker";
import { periodDates, type PeriodSpan } from "./period";
import { ThemeToggle } from "./ThemeToggle";
import { UserAvatar } from "./UserAvatar";
import { resolveProfileDisplay, type UserProfile } from "./userProfile";

export function webPageLabelKey(page: string): TranslationKey {
  if (page === "Overview") return "web.home";
  if (page === "Transactions") return "web.activity";
  if (page === "Reports") return "web.insights";
  return `nav.${page}` as TranslationKey;
}

export function AppTopbar({
  page,
  demo,
  session,
  userProfile,
  currency = "AED",
  onOpenProfile,
  onOpenSettings,
}: {
  page: string;
  demo: boolean;
  session: Session | null;
  userProfile?: UserProfile | null;
  currency?: string;
  onOpenProfile?: () => void;
  onOpenSettings: () => void;
}) {
  const { t } = useLocale();
  const display = resolveProfileDisplay({
    profile: userProfile,
    sessionUser: session?.user,
    demo,
    demoLabel: t("workspace.demo"),
  });
  return (
    <header className="topbar">
      <span>
        {t("topbar.breadcrumb")} <span className="slash">/</span>{" "}
        <b>{t(webPageLabelKey(page))}</b>
      </span>
      <div className="topbar-right">
        <LanguageToggle />
        <ThemeToggle />
        <span className="currency-pill">
          {currency} <span>{t("topbar.country")}</span>
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label={t("common.settings")}
          title={t("common.settings")}
          onClick={onOpenSettings}
        >
          <SettingsIcon size={17} />
        </button>
        <button
          type="button"
          className="small-avatar-btn"
          aria-label={onOpenProfile ? t("nav.Profile") : t("common.settings")}
          title={display.displayName}
          onClick={onOpenProfile ?? onOpenSettings}
        >
          <UserAvatar
            avatarUrl={display.avatarUrl}
            initials={display.initials}
            accent={display.accent}
            size={32}
            alt={display.displayName}
            className="small-avatar"
          />
        </button>
      </div>
    </header>
  );
}

export function AppPageHeader({
  page,
  demo,
  loading,
  busy,
  error,
  month,
  rangeFrom,
  span,
  activeMonths,
  onExitDemo,
  onPrimaryAction,
  onRetry,
  onPeriodChange,
}: {
  page: string;
  demo: boolean;
  loading: boolean;
  busy: boolean;
  error: string;
  month: string;
  rangeFrom: string;
  span: PeriodSpan;
  activeMonths: Set<string>;
  onExitDemo: () => void;
  onPrimaryAction: () => void;
  onRetry: () => void;
  onPeriodChange: (next: {
    span: PeriodSpan;
    month: string;
    from?: string;
  }) => void;
}) {
  const { t } = useLocale();
  const title = t(webPageLabelKey(page));
  const subtitle = t(
    page === "Overview" ? "web.homeDescription"
      : page === "Transactions" ? "web.activityDescription"
      : page === "Reports" ? "web.insightsDescription"
      : `header.subtitle.${page}` as TranslationKey,
  );
  const primaryActionLabel =
    page === "Accounts"
      ? t("action.addAccount")
      : page === "Categories"
        ? t("action.addCategory")
        : page === "Recurring"
          ? t("action.addRecurring")
          : page === "Budgets"
            ? t("action.addBudget")
            : page === "Goals"
              ? t("action.addGoal")
              : page === "Net Worth"
                ? t("action.addItem")
                : t("action.addTransaction");
  return (
    <>
      {demo && (
        <div className="demo-banner">
          <span>{t("demo.banner")}</span>
          <button onClick={onExitDemo}>
            {t("demo.signInToSave")} <ArrowRight size={14} className="rtl-flip" />
          </button>
        </div>
      )}
      <div className="page-heading" id="workspace-heading">
        <div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        {page !== "Profile" && (
          <button
            className="primary"
            disabled={loading || busy}
            onClick={onPrimaryAction}
          >
            <Plus size={18} />
            {primaryActionLabel}
          </button>
        )}
      </div>
      {error && (
        <div className="error" role="alert">
          {error} <button onClick={onRetry}>{t("common.retry")}</button>
        </div>
      )}
      {loading && (
        <div className="loading-inline" role="status">
          {t("common.loadingWorkspace")}
        </div>
      )}
      {(page === "Overview" ||
        page === "Transactions" ||
        page === "Reports") && (
        <div className="period-row">
          <PeriodPicker
            label={t("common.dateRange")}
            month={month}
            from={rangeFrom}
            span={span}
            spans={["month", "custom", "ytd", "12", "all"]}
            currentMonth={today().slice(0, 7)}
            activeMonths={activeMonths}
            onChange={onPeriodChange}
          />
          <span className="muted">{periodDates(span, month, rangeFrom)}</span>
        </div>
      )}
    </>
  );
}

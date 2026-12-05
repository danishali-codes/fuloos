import { ArrowDownToLine, ArrowRight, ChartNoAxesCombined, ReceiptText, Wallet } from "lucide-react";
import { LanguageToggle } from "./LanguageToggle";
import { ThemeToggle } from "./ThemeToggle";
import { useLocale } from "./i18n";

// Keep the portal at the existing origin and path. OAuth allowlists, application
// links and the PWA start URL all continue to resolve to the same application.
export const WEB_LOGIN_URL = "/?login=1";
const RELEASES = "https://github.com/danishali-codes/fuloos/releases/latest";

export function isPublicWebEntry(
  location: Pick<Location, "pathname" | "search" | "hash">,
  installed: boolean,
): boolean {
  return !installed && location.pathname === "/" && !location.search && !location.hash;
}

export function WebLanding({ onDemo }: { onDemo: () => void }) {
  const { t } = useLocale();
  const previewItems = [
    { label: "web.landingAccounts", icon: Wallet },
    { label: "web.landingActivity", icon: ReceiptText },
    { label: "web.landingReports", icon: ChartNoAxesCombined },
  ] as const;
  return (
    <div className="web-auth public-qadr">
      <header className="public-qadr-header">
        <a className="brand" href="/">
          <span className="brand-icon"><img src="/icons/icon.svg" alt="" width={34} height={34} /></span>
          {t("brand.name")}
        </a>
        <div className="public-qadr-tools">
          <LanguageToggle />
          <ThemeToggle />
          <a className="secondary" href={WEB_LOGIN_URL}>{t("web.logIn")}</a>
        </div>
      </header>
      <main className="public-qadr-main">
        <div className="public-qadr-hero">
          <div>
            <div className="eyebrow">{t("web.landingKicker")}</div>
            <h1>{t("web.landingTitle")}</h1>
            <p>{t("web.landingBody")}</p>
            <div className="public-qadr-actions">
              <a className="primary" href={WEB_LOGIN_URL}>{t("web.openQadr")} <ArrowRight size={17} className="rtl-flip" aria-hidden /></a>
              <a className="secondary" href={RELEASES}><ArrowDownToLine size={17} aria-hidden /> {t("web.downloadAndroid")}</a>
            </div>
            <button type="button" className="text-button" onClick={onDemo}>{t("auth.exploreDemo")} <ArrowRight size={15} className="rtl-flip" aria-hidden /></button>
          </div>
          <section className="public-qadr-preview" aria-labelledby="public-qadr-preview-title">
            <div className="eyebrow">{t("web.landingPreview")}</div>
            <h2 id="public-qadr-preview-title">{t("web.budgetOverview")}</h2>
            <div className="public-qadr-example">
              <span>{t("web.totalSpent")}</span>
              <strong><bdi>{t("web.previewAmount")}</bdi></strong>
              <svg viewBox="0 0 420 75" aria-hidden="true" preserveAspectRatio="none">
                <path d="M0 18H420 M0 45H420 M0 72H420" />
                <polyline points="0,68 55,61 104,62 153,47 213,45 271,32 325,34 385,16 420,8" />
              </svg>
            </div>
            <ul>
              {previewItems.map(({ label, icon: Icon }) => (
                <li key={label}><Icon size={18} aria-hidden />{t(label)}</li>
              ))}
            </ul>
          </section>
        </div>
        <div className="public-qadr-details">
          <div><h2>{t("web.browserTitle")}</h2><p>{t("web.browserBody")}</p></div>
          <div><h2>{t("web.androidTitle")}</h2><p>{t("web.androidBody")}</p></div>
        </div>
      </main>
    </div>
  );
}

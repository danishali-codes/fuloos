import { useLayoutEffect, useRef } from "react";
import { Ellipsis, Home, LineChart, List, Wallet } from "lucide-react";
import { translateText as uiText } from "../i18n";

export const mobileTabs = [
  { id: "Overview", label: "Home", icon: Home },
  { id: "Transactions", label: "Activity", icon: List },
  { id: "Accounts", label: "Accounts", icon: Wallet },
  { id: "Insights", label: "Insights", icon: LineChart },
  { id: "More", label: "More", icon: Ellipsis },
] as const;

export type MobileTabId = (typeof mobileTabs)[number]["id"];

export function MobileBottomNav({ activeTab, pendingAlertCount, onSelectTab }: {
  activeTab: MobileTabId;
  pendingAlertCount: number;
  onSelectTab: (tab: MobileTabId) => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const shell = nav?.closest<HTMLElement>(".m-app");
    if (!nav || !shell) return;
    const reserveSpace = () => shell.style.setProperty("--m-nav-height", `${nav.offsetHeight}px`);
    reserveSpace();
    const observer = new ResizeObserver(reserveSpace);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      shell.style.removeProperty("--m-nav-height");
    };
  }, []);

  return (
    <nav ref={navRef} className="m-dock-pill" aria-label={uiText("Primary navigation")}>
      {mobileTabs.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button"
          className={activeTab === id ? "m-dock-tab is-active" : "m-dock-tab"}
          aria-current={activeTab === id ? "page" : undefined}
          onClick={() => onSelectTab(id)}>
          <span className="m-dock-tab-icon" aria-hidden="true">
            <Icon size={22} />
            {id === "More" && pendingAlertCount > 0 && <span className="m-dock-dot" />}
          </span>
          <span>{uiText(label)}</span>
        </button>
      ))}
    </nav>
  );
}

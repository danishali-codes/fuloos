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
  return (
    <nav className="m-dock-pill" aria-label={uiText("Primary navigation")}>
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

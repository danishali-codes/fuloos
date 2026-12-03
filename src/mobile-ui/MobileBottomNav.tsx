import {
  Ellipsis,
  Home,
  LineChart,
  List,
  Plus,
  Wallet,
} from "lucide-react";
import { translateText as uiText } from "../i18n";

export type MobileTabId = "Overview" | "Transactions" | "Insights" | "Accounts" | "More";

export function MobileBottomNav({
  activeTab,
  pendingAlertCount,
  disabled,
  onSelectTab,
  onQuickAdd,
}: {
  activeTab: MobileTabId;
  pendingAlertCount: number;
  disabled?: boolean;
  onSelectTab: (tab: MobileTabId) => void;
  onQuickAdd: () => void;
}) {
  return (
    <div className="m-dock-wrap">
      <div className="m-dock-inner">
        <nav className="m-dock-pill" aria-label={uiText("Primary navigation")}>
          <button
            type="button"
            className={`m-dock-tab ${activeTab === "Overview" ? "is-active" : ""}`}
            aria-current={activeTab === "Overview" ? "page" : undefined}
            onClick={() => onSelectTab("Overview")}
          >
            <span className="m-dock-tab-icon">
              <Home size={19} />
            </span>
            <span>{uiText("Home")}</span>
          </button>

          <button
            type="button"
            className={`m-dock-tab ${activeTab === "Transactions" ? "is-active" : ""}`}
            aria-current={activeTab === "Transactions" ? "page" : undefined}
            onClick={() => onSelectTab("Transactions")}
          >
            <span className="m-dock-tab-icon">
              <List size={19} />
            </span>
            <span>{uiText("Activity")}</span>
          </button>

          <button
            type="button"
            className={`m-dock-tab ${activeTab === "Insights" ? "is-active" : ""}`}
            aria-current={activeTab === "Insights" ? "page" : undefined}
            onClick={() => onSelectTab("Insights")}
          >
            <span className="m-dock-tab-icon">
              <LineChart size={19} />
            </span>
            <span>{uiText("Insights")}</span>
          </button>

          <button
            type="button"
            className={`m-dock-tab ${activeTab === "Accounts" ? "is-active" : ""}`}
            aria-current={activeTab === "Accounts" ? "page" : undefined}
            onClick={() => onSelectTab("Accounts")}
          >
            <span className="m-dock-tab-icon"><Wallet size={19} /></span>
            <span>{uiText("Accounts")}</span>
          </button>

          <button
            type="button"
            className={`m-dock-tab ${activeTab === "More" ? "is-active" : ""}`}
            aria-current={activeTab === "More" ? "page" : undefined}
            onClick={() => onSelectTab("More")}
          >
            <span className="m-dock-tab-icon">
              <Ellipsis size={19} />
              {pendingAlertCount > 0 && (
                <span className="m-dock-dot" aria-hidden />
              )}
            </span>
            <span>{uiText("More")}</span>
          </button>
        </nav>

        <button
          type="button"
          className="m-dock-fab"
          disabled={disabled}
          aria-label={uiText("Add transaction")}
          onClick={onQuickAdd}
        >
          <Plus size={25} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}

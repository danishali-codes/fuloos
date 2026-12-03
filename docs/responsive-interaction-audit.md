# Stage 1 responsive interaction audit

The browser audit used localhost, generated PocketBase identities and the bundled sample ledger. Web checks used Chromium at 320, 360, 390, 412 and 1280 CSS pixels. Phone account checks used touch emulation at 740px height. The authenticated route checks used 800px height. The Android UI checks used the supported Vite development entry point `/?apk=1`.

## Authenticated web coverage

Each row below was reached through sign-in and the visible sidebar, bottom bar or More drawer at all five widths. The signed-in, initially empty workspace exposed different controls from the populated demo. All 55 route/width combinations had zero horizontal document overflow in the measured state. A route visit checks reachability and document geometry. Controls listed under inventory were visible in the desktop fixture. The exercise column identifies the interactions actually performed across widths.

| Screen | Visible control inventory | Interactions exercised |
| --- | --- | --- |
| Overview | Add transaction, Previous month, Date range: December 2026. Change, Next month, Hide balances, View all accounts, Add an account Bring your money together, Where it went, View all, Manage, View all goals, Add goal, Open Net Worth | Add transaction, Date range: |
| Transactions | Add transaction, Previous month, Date range: December 2026. Change, Next month, Import CSV, Import SMS, Captured alerts, Import PDF, Export CSV, Edit selected, Delete selected, Clear selection | Captured alerts |
| Inbox | Add transaction, Scan / Link SMS, Staged Inbox (0), Uncategorised in Ledger (0), Unparsed Formats (0) | Uncategorised in Ledger, Unparsed Formats, Staged Inbox |
| Recurring | Add recurring, Schedules 0, Suggestions, Upcoming 0, History 0, Insights, Automation preferences, All 0, Active 0, Overdue 0, Paused 0 | Schedules, Suggestions, Upcoming, History, Insights, Add recurring |
| Budgets | Add budget, Previous month, Budget month: December 2026. Change, Next month | Add budget |
| Goals | Add goal, All, Active, Completed, Paused, Create your first goal | Add goal |
| Net Worth | Add item, 6M, 12M, 24M, All (0), Assets (0), Liabilities (0), Add asset or liability | Add item |
| Reports | Add transaction, Previous month, Date range: December 2026. Change, Next month, Manage budgets, Export CSV, Print / Save PDF, Expenses, Income | Opened screen and measured viewport |
| Accounts | Add account, SMS Auto-Capture, Debt payoff planner | Add account, Debt payoff planner, SMS Auto-Capture |
| Categories | Add category, Manage rules (0) | Add category, Manage rules |
| Profile | Upload profile photo, Upload photo, #147a56, #22c58b, #2f6f8f, #6d5bd0, #c26b2d, #b84a62, Save profile, Open Settings & Security, Sign Out | Open Settings & Security |

Shared header controls were language, theme, Settings and Profile. Account names, color choices and dates vary with the fixture. The three transaction import buttons were disabled in the empty workspace. The populated demo suite exercises CSV and synthetic SMS import, and PDF statement preview.

### Opened surfaces and available actions

The following buttons were enumerated after opening the surface in the signed-in fixture. This is an inventory of reachable controls. A click-through or save is counted only where identified elsewhere in this report.

| Entry point | Surface | Visible buttons |
| --- | --- | --- |
| Overview | Add transaction | Close dialog, Expense, Income, Transfer, Currency, Split across categories, Cancel, Add transaction |
| Overview | Date range: | Month, Custom, YTD, 12M, All, Previous year, Next year, January 2026, February 2026, March 2026, April 2026, May 2026, June 2026, July 2026, August 2026, September 2026, October 2026, November 2026, December 2026 (this month) |
| Recurring | Add recurring | Close dialog, Expense, Income, Currency, Cancel, Add recurring |
| Budgets | Add budget | Close dialog, Cancel, Save budget |
| Goals | Add goal | Close dialog, Select color #1d5b48, Select color #b08448, Select color #619a92, Select color #696198, Select color #768db1, Select color #b68aa0, Select color #c79857, Cancel, Save goal |
| Net Worth | Add item | Close, Cancel, Add item |
| Accounts | Add account | Close dialog, Currency, Pick an emoji, Choose #1d5b48, Choose #b08448, Choose #696198, Choose #619a92, Choose #b86e69, Choose #768db1, Choose #e29338, Choose #c75683, Choose #397bbe, Choose #7b9845, Choose #9446a8, Choose #535f70, Shuffle colors, Cancel, Add account |
| Accounts | Debt payoff planner | Close dialog, Done |
| Categories | Add category | Close dialog, Pick an emoji, Choose #1d5b48, Choose #b08448, Choose #696198, Choose #619a92, Choose #b86e69, Choose #768db1, Choose #e29338, Choose #c75683, Choose #397bbe, Choose #7b9845, Choose #9446a8, Choose #535f70, Shuffle colors, Cancel, Add category |
| Categories | Manage rules | Close, New rule, Done |
| Profile | Open Settings & Security | Close, Reporting currency, Verify email, Sign out, Sign out everywhere, Have a verification token?, Enable 2FA, Set up PIN, Change password, Change email, Save preferences, Send test email, Send test push, Create household, Join household, Manage rules, Manage SMS, Captured alerts, Couldn't read, Export transactions (CSV), Full backup (JSON), Delete…, Done |

## Interaction and state evidence

| Surface | Exercised | Remaining coverage |
| --- | --- | --- |
| Phone bank-account actions | Web and Android shared shell at all four phone widths. Tapped Accounts and a fixture row or action trigger, checked active navigation, minimum 44px Accounts tab width, viewport-bottom alignment, initial focus, Tab to View Activity/transactions, Escape and restored focus. Delete opened the downstream confirmation. | TalkBack, OS back gesture, orientation change while open, and deletion countdown completion. |
| Account creation | Signed-in empty form failed required-field validation on all five widths. A delayed fixture POST disabled save. A synthetic 503 left the editor open with an error. Retrying successfully created the account on each width. Desktop demo also created an account. | Every currency, icon and credit-card-specific validation branch. |
| Navigation and Profile | Both authenticated and demo paths. Mobile web More exposes Inbox. The shared Android shell exposes Accounts and Reports. A long synthetic login identifier reproduced horizontal overflow on Profile at all four phone widths. The repeated measurements showed zero overflow. | OS keyboard overlap, 200% text scaling and device-specific inset behavior. |
| Transactions and global actions | Desktop demo suite created, edited and deleted a transaction, edited a receipt, imported CSV/SMS, previewed PDF, confirmed a captured alert, changed months, switched theme, and translated editors to Arabic. Authenticated Inbox switched between staged, uncategorised and unparsed states at each width. | Every bulk-selection combination, split validation, transfer reconciliation, queue cancellation and transient toast. |
| Planning and reports | All five Recurring tabs opened on each width. Desktop demo created and confirmed recurring, created an over-limit budget, contributed to a goal, recorded an asset valuation and rendered reports. | Every recurring suggestion review, debt strategy, projection, print/export failure and destructive branch. |
| Settings, profile and identity | Signed in with a local account. Opened settings from Profile. Desktop demo exercised household and notification preferences, notification deep linking and backup preview. | Real OAuth, email delivery, MFA, biometrics, app lock timeout, remote account deletion, production push, restore confirmation and every profile upload failure. |
| Android shared UI | Visited Home, Activity, Insights, Accounts, More, Profile, SMS Inbox, Budgets, Reports, Recurring, Goals, Net Worth and Categories at four widths with sample data (52 route/width checks). Budgets opens within Insights. | Native SMS permissions, background capture, hardware back, system file picker, physical device and WebView rendering. |
| Native dialogs and status feedback | Account sheet placement, action visibility, Escape, focus transfer and delete-confirmation entry were tested. Existing desktop tests exercised confirmation and successful saves. | Full keyboard traversal of other dialogs and pickers, every toast duration and announcement, all failure states and every Android dialog transition. |

## Verification

- Node 24 unit suite passed 388 tests. The PocketBase integration suite passed both isolation and atomic-operation tests.
- The production TypeScript/Vite build and shared SMS-engine build passed. The dependency audit reported zero vulnerabilities.
- The browser suite includes 20 existing scenarios and eight phone account-sheet cases. The Playwright browser CDN returned HTTP 403 in this environment. Tests used a separately installed Chromium executable and a local launcher configuration.
- Android debug assembly stopped before compilation because Gradle could not download its distribution. The browser-mode Android results cover shared React and CSS. Physical device, real SMS, provider-backed identity, visual pixel comparison, screen-reader speech and exhaustive action/state combinations remain unverified.

# Roadmap

- [x] Mobile cleanup: compact shared headers and page section menus (Billing, Waypoint, Supplies, Accounts)
- [x] Mobile dashboard: prioritize time clock and shifts; expand summaries and reports on demand
- [x] Verify shared mobile controls and desktop preservation without changing permissions
- [ ] Full signed-in mobile page checks (blocked: external Supabase session unavailable; shared controls verified separately)

- [x] Saved billable items catalog; invoice lines pick from a dropdown (for billing-by-item reports)
- [x] Supply drop-offs editable after the fact (customer/account, delivery date, qty) and delivery date choosable when logging
- [x] Fix Oct 7 multifold drop-off with no customer → Stelfast
- [x] Copy delivery dates typed into drop-off notes into the delivery date
- [x] BooksGPT invoice export (Billing → Invoices → Export for BooksGPT)
- [x] Danger zone: password required + emailed confirmation link before account deletion
- [x] Hide QuickBooks recurring suggestions that aren't recurring transactions in QuickBooks
- [x] Confirm the 5 close-match QuickBooks recurring suggestions (Ganley at full $3,145, no credit)
- [x] Confirm the 15 exact-match QuickBooks recurring suggestions (latest amounts)
- [x] Review remaining QuickBooks recurring suggestions
- [x] Turn on recurring schedules starting December 1 (Aquatic seasonal + Westlake extras stay off)
- [x] Planning calendar: hidden from Project Crew Leads; per-manager on/off toggle; leave on for Brianna
- [x] Remove Estimating for Project Crew Leads (frontend + database)
- [ ] Password reset emails: send via invite sender (plan pending approval)
- [x] Crew leads: no estimating even with admin; close creator/owner exceptions
- [x] Crew leads: view schedules only, no editing (defaults, Brianna, database, app)
- [x] Waypoint search: include lost/aged when searching, match account names, normalize spacing
- [x] Training Planner: worker sessions linked to draft schedules, publishing required, assigned manager required
- [x] Manager dashboard: show that manager's trainees for the current week
- [x] New Account Calendar: managers' lookahead restricted to existing Accounts entries
- [ ] Calendar signed-in end-to-end and desktop/phone visual checks (blocked: external Supabase session unavailable)

- [x] Worker dashboard MOD card

- [x] Supply deliveries: account supply flags, stocking profiles, scheduling, My Deliveries, exceptions/history
- [ ] Set supply responsibility on each account and build stocking profiles (needs your team's contract knowledge)

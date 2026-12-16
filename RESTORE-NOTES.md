# metro-leaves — restore notes

Written after the Apps Script project was accidentally deleted on 2026-12-16 and rebuilt.

## Where things live
- Site (GitHub Pages): https://abwmatthew.github.io/metro-leaves/  (repo abwmatthew/metro-leaves, branch main)
- Backend: Google Apps Script project `1YDDWOqiCTg5CTD1LlUgomwIDP-5l2-eMQAM0pS5t10NN4E0tfL4s7kg9` (owner abwmatthew@gmail.com)
- Web app deployment URL used by app.js (constant `API_URL` at the top of app.js):
  https://script.google.com/macros/s/AKfycbyEasOtVjqIyjKcMidl5pq6pnkuNAi7_4JTqC8yWjPJw3QJuWxdM6TGnrgBUlKVFUcFww/exec
- Sheet: `1NT-XOHfK2MpMTk6hi-_MMFRox6IeNv1QZMGpgUxi_xE`
  Tabs: Employees, الحركة, Archive, الدخول, السجل, Admins
- Apps Script source: `GoogleAppsScript.gs` in this repo (paste into the editor, save, deploy a new version).

## Deployment settings
- Execute as: the owner (abwmatthew@gmail.com)
- Who has access: anyone
- Project timezone: (GMT+02:00) Cairo

## Script properties
| key | meaning | notes |
| --- | --- | --- |
| `os:key` | OneSignal REST key | must be re-entered after any project rebuild |
| `os:sub` | panel (admin) push subscription ids, JSON list | rebuilds when the admin taps enable in the panel |
| `renew:last` | date the daily renewal pass last ran | regenerates |
| `rev` | cache-buster counter | regenerates |
| `seen:<badge>` | last-seen balance snapshot per employee | regenerates on next login |
| `renewnote:<badge>` | pending renewal notice for one employee | written at renewal, deleted on first view |

## Triggers
- One daily trigger: `empRenewalReminders`, 8-9 PM Cairo. Reads the sheet, sends the 7-days-before push to anyone due. Never writes balances.
- `ensureReminderTrigger()` re-creates it automatically on the first web request if it is missing.

## What was lost in the deletion and does not come back by itself
- `os:key` was re-entered by hand (value is in the password manager / ask the owner).
- `os:sub` (panel push subscriptions): the admin has to tap enable once in the panel again.
- `seen:*` snapshots: employees may see one extra "changed" flash on their next login.

## 2026-12-17 — login flow change (v6)
- First entry no longer needs a mobile in the sheet. The employee types the fingerprint, then creates a code and registers his own mobile. The app writes that mobile into column J of the Employees sheet, in the same locked step that saves the code. That column is now app-owned for anyone who registers.
- Rows that already have a mobile (the four original employees) keep the old rule: the typed mobile must match, and the app never overwrites it.
- A mobile already registered to another badge is refused. Wrong first-entry attempts count against the same 3-attempt / 15-minute lockout as wrong passwords.
- Login accepts the fingerprint or the registered mobile.
- Mobiles are written as text ("'0…") so the leading zero survives; writing them as numbers made 01000000001 into 1000000001 and broke the wa.me links.
- New admin action `admin_set_mobile` (panel button «تصحيح التليفون» next to «تغيير الكود»): sets or clears a person's mobile, refuses a number owned by another badge, logs «تصحيح موبايل» / «مسح موبايل».
- Balance-change push: `notifyBalanceChanged()` is called once from `adminAdjust` (one change = one push, and a retried request returns before it) and once per person from `autoRenewPass` after all leave types are written. Wording: «تم تحديث رصيد إجازاتك» / «افتح التطبيق لمعرفة التفاصيل.». The renewal push keeps its greeting and no longer lists any balance figures.

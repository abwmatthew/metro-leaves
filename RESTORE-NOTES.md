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

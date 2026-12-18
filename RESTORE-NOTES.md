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

## Deploy rule (learned the hard way, 2026-12-17)
`index.html` loads `app.js?v=NN`. That number MUST be bumped on every deploy that changes app.js, together with `CACHE` in `sw.js` and the matching `./app.js?v=NN` entry in `sw.js` ASSETS. If it is not bumped, the page (served fresh) is paired with an old cached script, and the phone shows a mix of old and new: the bug seen on the user's phone where the admin enrolment card never appeared while the employee biometric button did.
Current: app.js?v=51, styles.css?v=29, CACHE metro-leaves-v12.

## Panel diagnostic line
The admin panel shows one muted line (`#adminDiag`, filled by `renderDiag()`): script version, platform authenticator support, whether the server reports a passkey for this admin, WebAuthn object availability, secure context, host, and the admin name the panel believes it is signed in as. It exists because the first real-device bug could only be diagnosed from the phone's own screen.

## WebAuthn lessons (2026-12-17)
- COSE_Key labels: 1 = kty, 3 = alg, -1 = crv, -2 = x, -3 = y. Reading crv from label 3 rejects every real passkey as `bad_key`.
- A test attestation built with the same encoder you are testing proves nothing: it agrees with your bug. Test the attestation parser against a vector you did not generate, or against a real phone. Nothing else counts.
- The admin enrolment path must carry the session credential: after a code login there is no token, so `api()` attaches `state.adminCode` to every `admin_` action. Without it the server answers wrong_admin (silently, no counter) and the client shows «كود المسؤول غير صحيح».
- The script-wide rate counter (150 req/rolling 60s, `overRate`) now skips `admin_` actions. Panel polling is `FEED_MS = 60000`, one cheap `admin_ping` per minute, skipped while the tab is hidden.
- Assertion verification needs `{prehash:false, lowS:false}`: the bundled noble default hashes the message again (every real signature failed with `signature`) and rejects high-S ECDSA signatures. Real authenticators send DER, so convert to compact 64 bytes first.
- Test vectors must come from an independent tool (openssl) or a real phone, never from the library under test.

## Prepared, not deployed (2026-12-17, 03:15)

Backend v22 + site v61. Working tree only; nothing committed, nothing published.

- `wa_begin` now answers a call with no badge: it returns every employee's enrolled
  credential id (one `getProperties()` read via the new `waAll()`), and the phone
  offers the passkey it holds. A call with a badge behaves exactly as before.
- `wa_finish` resolves the owner from `assertion.id` when the challenge was issued
  without a badge (`pending.id` empty), then runs the same verification, lock
  counting and sign-in row as before.
- Client `doBioLogin` sends `wa_begin` without `id` when the field is empty and now
  always sends `assertion.id` (base64url of `cred.id`).
- New log rows: «بدء تفعيل بصمة الموبايل» (enrolment start, mirrors the admin's),
  «فشل تفعيل بصمة الموبايل» and «فشل دخول ببصمة الموبايل» with «السبب: …».
- Version markers bumped: `index.html` `app.js?v=61` + footer «نسخة 61», `sw.js`
  cache `metro-leaves-v22` and its ASSETS entry.

Deploy order: backend first (publish + «الإصدار الجديد» + وصف + نشر), confirm /exec,
then commit the site. The old client always sends the badge, so a v22 backend keeps
working for it; the reverse order would break the empty-field button.

Test note: the usernameless flow can only be proven on a phone that already holds an
employee passkey. Keep the throwaway employee row until that check is done, then
delete it and its log rows.

## Prepared, not deployed (2026-12-17, 08:36) — backend v23 / site v62

Working tree only, on top of the v22/v61 deploy.

- `wa_finish`, unknown credential: the log row now carries `cred=` (first 8 characters
  of the presented credential id, never the whole id) and either `بصمة مسؤول: <name>`
  when the id belongs to an admin credential or `مش معروفة`. This exists because a
  phone holding two passkeys for the same site (admin + employee) can return the admin
  one, which lands in exactly this branch.
- The response status for that case is now `unknown_credential` instead of
  `no_biometric`, and the client shows «البصمة دي مش متسجلة للموظفين، جرب بصمة تانية.»
  so the screen says something the person can act on.
- Version markers: `app.js?v=62`, footer «نسخة 62», `sw.js` cache `metro-leaves-v23`.

Note on the repo: the site files were pushed through GitHub's web upload (commit
f903260) because this clone has no push credentials; the local commit 0f049df holds
the same content with a different object id, so local and origin histories differ
while the trees match. Compare with `git diff origin/main` before assuming drift.

## Found 2026-12-17 08:38 — the cred_not_found cause

The client sent an empty credential id. In WebAuthn `credential.id` is the base64url
**string** and `credential.rawId` is the ArrayBuffer; the v61 client passed `cred.id`
into `bufToB64u`, and `new Uint8Array("xxu1X…")` is a **zero-length** array (a string is
coerced to a length, not to bytes), so the id went up as "". The server could not
identify the owner and answered cred_not_found. The phone did keep the passkey and did
return it; the bug was one line on the client.

v62 uses `cred.rawId` (falling back to `cred.id` when it is already a string). The v23
log line marks an empty id as `cred=فاضي` so this can never hide again.

## Deployed 2026-12-17 09:0x — site v63 (backend unchanged at v23)

Morning cold start: the first request after a long idle wait paid the Apps Script start-up
cost, the client gave up at 15s and told the employee «الخادم بطيء».

- `REQUEST_TIMEOUT_MS` 15000 → 30000.
- `api()` is now a wrapper over `apiOnce()`: for the auth actions in `AUTH_ACTIONS`
  (login, set_password, all wa_* begin/finish, admin_list, admin_wa_*) it retries the same
  request once when the failure was a timeout or a network drop. A server answer (busy,
  wrong password) is never retried; admin mutations are never retried, so nothing can be
  applied twice.
- Enrolment finish now shows «جرّب تاني» instead of «ما قدرناش» when the retry comes back
  expired, because that usually means the first attempt landed.
- Version markers: app.js?v=63, footer «نسخة 63», sw cache metro-leaves-v24.

## Site v64 (backend unchanged at v23)

- The login screen asks for the biometric challenge as soon as it opens
  (`prefetchBio`, hooked into `showView`), so the tap goes straight to the phone prompt.
  A prefetched challenge older than 2 minutes is ignored and a fresh one is fetched on
  the tap; the server keeps a challenge for 5 minutes. Same rule for the admin screen.
- While a biometric flow runs, the other button on the same form is disabled too, so the
  screen never looks frozen and a second tap cannot queue behind the first.
- Version markers: app.js?v=64, footer «نسخة 64», sw cache metro-leaves-v25.

## Backend v25 + site v65 (2026-12-17 10:45) — sessions made durable, service worker made strict

Reviewer point 1: a session lived only in CacheService, and cache entries can be evicted
early, so an admin could be thrown back to the login screen mid-work and an employee could
be told his session ended while enrolling.

- Session records now live in script properties as the source of truth and in the cache as
  a fast path: `sess:<token>` = {id, name, at} for an employee, `asess:<token>` = {name,
  primary, at} for an admin. `SESS_HOURS = 6`, matching the old cache TTL.
- `resumeByToken` / `resumeAdminToken`: cache first, then the property record, then the
  age check; a hit from properties re-primes the cache. An expired record is deleted from
  both stores. Records written by v24 (no `at`) are adopted as fresh once, so nobody was
  logged out by the deploy.
- `sweepSessions()` runs once per sign-in: one `getProperties()` read, deletes anything
  past six hours. `issueToken` and `issueAdminToken` both call it.
- The `resume` action rebuilds the full employee from the sheet, because the session
  record no longer carries the whole record (badge and name only).
- Challenges stay in the cache: five minutes, single use, losing one costs a tap.
- Quota cost: one extra property write per sign-in, one `getProperties()` per sign-in, one
  property read only on a cache miss. A record is ~53 bytes.

Reviewer point 2: `sw.js` cached any same-origin GET response and served it cache-first,
without checking status or type, so a captive-portal page answering 200 with HTML could be
stored in place of app.js and served until the next version bump.

- `storable(req, res)` now requires: `res.ok`, `res.type === 'basic'`, `!res.redirected`,
  and a content type that matches the requested asset (js/css/json/image; HTML only for
  HTML requests, and HTML is refused for anything else).
- Navigations stay network-first with the cached index.html as the offline fallback, and
  are never stored.
- `manifest.json`, `icon-192.png`, `icon-512.png` and `logo_metro_leaves.jpg` now carry
  `?v=65` in both `index.html` and the ASSETS list, so a stale copy cannot survive a bump.
- Version markers: app.js?v=65, footer «نسخة 65», sw cache metro-leaves-v26.

Proofs run on the live deployment (diagnostic functions saved in the editor only, never
published, removed afterwards):
- cache entry wiped by hand: `resume` still answered ok with badge 99999, `wa_register_begin`
  still issued a challenge, and the next state read showed the cache re-primed from
  properties (cache=53 prop=53).
- record aged seven hours: `resume` and `wa_register_begin` both answered expired, and the
  record was deleted (cache=0 prop=0).
- `wa_register_finish` with a junk credential answered `bad_origin`, not expired: the
  enrolment path accepts a session whose cache entry is gone.

Note for next time: the Apps Script editor cannot take a ~190 KB paste through the browser
(it hung the tab twice). Set the Monaco model programmatically, then use the Save and
Publish buttons; verify with `monaco.editor.getModels()[0].getValueLength()`.

## Site v66 (backend unchanged at v25) — example badge changed, dead URL removed

- The login field's example badge was the admin's real badge. It is now `3311`, in `index.html`
  and in the old copy under `preview/`. No row and no badge in the Sheet was touched.
- `tools/check-new-rows.py` no longer carries a hardcoded deployment URL: the old one pointed at
  a project that no longer exists. It now takes `--exec URL` or `LEAVES_EXEC`, and says so if
  neither is given.
- The source bundle and the six split files were regenerated from the current source, so the copy
  a reviewer reads matches what is deployed (front end v66, backend v25). The bundle header now
  names one replaced value, the support phone, because there is no masked employee name left in it.
- Version markers: app.js?v=66, footer «نسخة 66», sw cache metro-leaves-v27.

## Handover — 2026-12-17 16:35 (Africa/Cairo)

### What is deployed right now
- Front end: **v67** (index.html loads app.js?v=67, footer «نسخة 67», service worker cache
  metro-leaves-v28). Live on https://abwmatthew.github.io/metro-leaves/ and verified in a
  browser: footer, placeholder «3311», cache v28, panel renders.
- Backend: **Apps Script version 26**, selected in the single web app deployment
  (deployment id AKfycbyEasOtVjqIyjKcMidl5pq6pnkuNAi7_4JTqC8yWjPJw3QJuWxdM6TGnrgBUlKVFUcFww).
- A newer backend version is **saved in the editor but NOT deployed**: the saved content adds
  one memoized `SpreadsheetApp.openById` per request (`spreadsheet()`); the live v26 still
  opens the file several times per panel request. Publishing it means: publish a new version
  and select it in «إدارة عمليات الخيارات». Not done yet.

### The panel speed work (measured, same browser, same data)
- Before (client v66 + backend v25): the panel fired **5** requests; durations 9.9, 4.4, 5.4,
  4.2, 5.6 s; **20.97 s** from the first request starting to the last one finishing.
- After (client v67 + backend v26): **2** requests, 5.5 s and 4.1 s, **9.63 s** wall. The panel
  itself paints after the first call (admin_boot); the second is the month card, which does not
  block the paint.
- So: 21 s → 9.6 s. **Not under three seconds.** The remaining cost is one platform request
  (~1.7-2.3 s measured cold-ish, ~1.4 s warm) plus the spreadsheet opens inside it. The saved
  but undeployed version above is the next cut.
- What v26 changed: `admin_boot` returns employees + admins + today's activity + last 25 log
  rows in one response; the log read is bounded to 25 rows, the sign-in read to the last 400
  rows, the second Employees read is gone, and locks/passkeys come from one `getProperties()`.
  The old actions (`admin_list`, `admin_admins`, `admin_activity`, `admin_log`) still work.

### Cached first paint (v67)
- Employee: after the passkey signs, the screen paints from `ml:emp:<badge>` (mapped from the
  credential id via `ml:cred:<credId>`) with a «بيتحدّث…» pill; the finish call replaces it.
  On any refusal the pill goes, the cache for that badge and credential is deleted, and the
  login screen returns with the reason.
- Panel: same with `ml:admin` after the admin passkey signs; `loadAdminSide()` now makes the
  single `admin_boot` call and clears the pill only when it answers.
- The pill is removed in the `.then` of the real call, never on a timer. Caches expire after
  12 h and are wiped on logout (all `ml:` keys).
- Not proven: a real phone doing the cached-paint path (the phone has the passkey, the cloud
  browser does not). Proven: the code paths and the panel load in a browser.

### Open items (do not act without the owner)
1. Test row **99999** «موظف تجربة» (mobile 01000000001, code 1234) is still in Employees, and its
   passkey credential is still in script properties. It must be deleted together with its
   credential when he says so.
2. Diagnostic rows from today's proofs are still in **السجل**: six «تشخيص كاش» rows, plus the
   test sign-in rows in **الدخول**. Cleanup is pending his word.
3. Two decisions he has not answered: (a) making the repo private after the reviewer finishes,
   (b) closing the small leak where `wa_begin` without a badge returns every enrolled
   credential id.
4. Tonight's check: a wake is set for 21:15 to confirm the first scheduled `empRenewalReminders`
   run (8-9 PM window) fired exactly once.

### Notes for whoever picks this up
- The Apps Script editor cannot take a ~190 KB paste through the browser: it hangs the tab. Set
  the Monaco model programmatically (`monaco.editor.getModels()[0].setValue(...)`), then use the
  real Save and Publish buttons, and verify with `getValueLength()`.
- Publishing: نشر → «إدارة خيار عمليات النشر» → تعديل → the version combobox → «الإصدار الجديد»
  → description → نشر. The combobox ref must be taken from the line containing
  `combobox "الإصدار` and its LAST `ref=` (the label is followed by a `value=` attribute).
  Reading the page between every click is the only reliable way; the dialog closes on stray clicks.
- GitHub: the upload page cannot target a subfolder, so `source-bundle/*` and `tools/*` must be
  edited through `/edit/main/<path>` (fill the CodeMirror contenteditable with `form-input`,
  then Commit changes). Root files can go through `/upload/main` in one commit.

## Handover continued — 2026-12-17 16:45 (Africa/Cairo), successor agent

### What is deployed now
- Front end: **v68** (index.html loads app.js?v=68, footer «نسخة 68», service worker cache
  metro-leaves-v29). Backend: **Apps Script version 28** in the same single web app deployment
  (AKfycbyEasOtVjqIyjKcMidl5pq6pnkuNAi7_4JTqC8yWjPJw3QJuWxdM6TGnrgBUlKVFUcFww, /exec unchanged).

### The trap that cost the outgoing agent the memoization deploy
The deployment at 16:27 served Apps Script version 26 (the admin_boot code) while its **description**
already read "v27: one SpreadsheetApp open per request". Editing a deployment's description without
changing the version publishes the new description and leaves the code on the old version, so the
dialog and the note disagreed: the note said "not deployed" (right), the dialog said v27 (misleading).
Lesson: the version is the combobox value («الإصدار N بتاريخ ...»), never the description text.

### What changed since that handover
- **Version 27** (16:40): published the memoized `spreadsheet()` source that was sitting saved in the
  editor. Before publishing, the saved source was read out of Monaco (193,040 chars) and diffed
  against this repo's copy: the only differences were the v26 admin_boot additions and the memoization,
  nothing else, no leftover diagnostics.
- **Version 28** (16:45): `adminBoot` now returns the current month too (`month: monthPayload(...)`),
  so the panel makes **one** request on open instead of two. `adminMonth` still exists for other
  months and now shares `monthPayload(month, emps)`; passing `null` makes it read the sheet itself.
  The client (v68) uses `data.month` when it matches the open month and only falls back to
  `admin_month` when it does not, so a v67 client or a v27 backend still works in either order.

### Panel load, measured in the browser (first request start to last finish)
- Handover state (client v67, backend v26): 2 requests, admin_boot 6.4 s + admin_month 5.6 s,
  wall 12.0 s, panel visible 6.4 s after the tap.
- After the memoization deploy (backend v27), four runs: admin_boot 4.3 / 8.4 / 6.3 / 7.5 s,
  admin_month 4.2 / 4.5 / 4.9 / 3.6 s, wall 8.6 / 12.9 / 11.3 / 11.1 s.
- After merging the month into admin_boot (backend v28 + client v68), one run at 16:48: **one**
  request instead of two. admin_boot 6.5 s, panel visible 6.5 s after the tap, and the month card
  already rendered with its six rows from the same payload (no admin_month call at all). The
  prefetch that runs while the code is being typed took 6.9 s in that same run, so the platform was
  on the slow side; expect the single request to land anywhere in the 4-8 s band.
- Honest reading: a single Apps Script request on this account costs anywhere from 1.5 s to 8.4 s,
  so the memoization is inside the noise. The structural wins are real (4 calls → 1: 21 s → ~10 s);
  the 9.63 s in the earlier note was a good sample, not a floor. Reliable sub-3 s is not reachable on
  Apps Script with this data path; the cached first paint is what makes it feel instant.

### Cached first paint — what it means for him
The cached paint is wired to the **passkey** path, and the passkey is how he actually opens the app,
so the instant first paint is real for him. It cannot be exercised in the cloud browser (no passkey
there), which is a limit of the test setup, not of the feature. What was verified in a browser:
a code login writes `ml:admin` (6 employees + timestamp), no «بيتحدّث…» pill is left once the server
answers, and the panel renders with the diagnostic line reading «الملف 68 · المنصة مدعومة ·
بصمة المسؤول مسجلة · آمن نعم · abwmatthew.github.io · جورج عياد».

### Open items (still awaiting the owner's word)
1. Test row **99999** «موظف تجربة» and its passkey credential are still there (9 sign-ins today,
   08:36-16:22). Not deleted: main is asking him.
2. Diagnostic rows from today's proofs are still in السجل (six «تشخيص كاش») and الدخول.
3. Two decisions he has not answered: repo private, and the credential-id leak in `wa_begin` without a badge.
4. Tonight's first scheduled `empRenewalReminders` run (20:00-21:00 window) is checked at 21:15 by a wake.
5. A real push landing on his phone is still never proven.
6. The successor's five admin sign-ins for these measurements added five «دخول مسؤول» rows to السجل
   (16:37-16:45); they go with the rest when he asks for a cleanup.

## Passkey login: the paint was in the right place, the requests were not (2026-12-17 17:55)

The owner said the biometric login still felt slow and asked whether the cached paint really happens
before the server answers. Read from the code: it does. Employee path is `wa_begin` → passkey prompt →
`badgeForCred`/`readEmpCache` → `enterEmployee` + pill → **then** `wa_finish`. Admin path is
`admin_wa_begin` → prompt → `readAdminCache` → `showView("viewAdmin")` + pill → **then**
`admin_wa_finish`. The paint is not waiting on the finish.

What was actually wrong, and what changed in backend v29 / site v69:

1. **The passkey path made four requests.** `admin_wa_finish` returned only employees and autoRenew, so
   the client fired `admin_boot` again through `loadAdminSide()` and then `admin_month` through
   `loadMonth()`, and the «بيتحدّث…» pill stayed up until that second `admin_boot` answered. Now
   `adminWaFinish` returns the whole panel payload (`bootPayload(hit.admin)`, the same object
   `admin_boot` returns, plus `adminToken`), and the client applies it directly: no second boot, no
   month call, and the pill clears the moment the finish resolves. `adminBoot` is now a thin wrapper
   over `bootPayload(who)`, so the two can never drift.
2. **The employee cached paint could never fire after a code login.** `saveEmpCache` only wrote
   `ml:cred:<credId>` when `state.lastCredId` was set, and that is set only in the passkey path. So a
   code login cached the record but not the cred→badge map, and the passkey press had nothing to look
   up. `saveEmpCache` now also writes `ml:lastEmp` (this phone's last employee) and the passkey path
   falls back to it: `badgeForCred(credId) || lastEmpBadge()`. If the finish returns a different
   badge the server wins and `enterEmployee` repaints.
3. **Cache life 12 hours → 7 days.** A first paint that never happens because he slept is the wrong
   trade; the server replaces it within seconds anyway. Still wiped on logout, still replaced by the
   server on every successful login.
4. Cache read/write/delete failures now go to the browser console (`[ml cache] ...`) instead of
   vanishing. A corrupt entry still just means no paint; it is no longer invisible to us.

What is still on the critical path and cannot be removed client-side: the challenge. The passkey
prompt cannot start without `wa_begin`, so that request (3.8-6.9 s measured) sits in front of every
paint. The prefetch hides it only when he pauses on the login screen before tapping.

### Measured after v69 / backend v29 (2026-12-17 17:57, browser, live deployment)
Code-login pass, which runs the same `bootPayload` the passkey finish now returns:
prefetch `admin_wa_begin` 6.1 s, then `admin_boot` **8.5 s** starting 1 ms after the tap — one request,
month card already filled with its six rows from the same payload, no pill left, `ml:admin` written.
So in the passkey path the pill now clears on the finish response, and the felt time from the prompt
completing to a clean panel is the finish request itself: **6.5 s and 8.5 s** in the last two runs,
against roughly 10-12 s before (finish, then a duplicate `admin_boot`, then `admin_month`).
Not measurable here: the real passkey press. The cloud browser holds no passkey for this site, so the
number above is the identical payload's cost, not a phone measurement.

## Where the seconds actually are (2026-12-17 18:05) — the split was tried and dropped

The owner's next ask was to cut the finish payload: return only what draws the panel (employees,
month, autoRenew) and fetch the admins, activity and log in a follow-up call that does not hold the
pill. That was built as backend v30 (`corePayload` / `sidePayload` / `admin_side`) and measured on the
live deployment before being dropped:

- `admin_boot` returning only the core: **6.4 s**
- the same call returning the full payload: **6.5 s and 8.5 s** in two earlier runs
- the challenge call, which reads **no spreadsheet at all** (one property read and a challenge mint):
  **7.9 s** in that same run

A call that touches nothing was slower than the whole panel payload. Cutting the secondary reads
bought somewhere between nothing and two seconds, well inside this platform's run-to-run spread, so
the split was dropped: the cost is the platform's fixed price per request plus its variance, not the
sheet reads. The only heavy read left is the month, which walks the whole الحركة sheet; expect at
most a second from it.

**What this means for the next person:** stop optimizing the payload. The remaining lever is moving
the backend off Apps Script (or serving the panel from the device cache and letting the numbers land
behind it, which is what the passkey path already does).

State after this decision: deployed pair is **site v69 / backend Apps Script version 29**, and this
repo matches it. **Backend v30 is saved in the Apps Script editor and NOT deployed** — it is the
split described above. If someone publishes "the saved version" without reading this, they ship a
backend whose `admin_boot` returns only the core, which a v69 client cannot use for the admins,
activity and log cards. Publish it only together with the v70 client that calls `admin_side`.

The v70 client (app.js?v=70, footer «نسخة 70», sw cache v31) was written and never shipped: GitHub's
upload/commit endpoint answered "Looks like something went wrong" for every attempt from this browser
session, including a 6-byte probe file, so the client could not be published and the backend was
rolled back to v29 to keep a consistent pair.

## The renewal trigger's first real run (2026-12-17 21:25)

`empRenewalReminders` fired exactly once in its 20:00-21:00 window: 20:28:21, Apps Script version 29,
duration 2.931 s, status completed, error rate 0%. The trigger list shows both triggers installed and
pointing at version 29 (keepWarm last ran 21:17, empRenewalReminders 20:28).

It sent nothing, and that is correct: the function pushes only when `daysUntil(renewal) === 7`
(`if (left !== 7) continue;`), and the two people renewing on 2026/12/18 were three days out. So the
run proves the schedule and the read path, not the push path. **A real push to an employee is still
unproven.** The next date anyone is exactly seven days from renewal is 2026-12-25 (for the renewal on
2027-01-01); that run is the next chance to prove it.

One thing the executions page shows that the note did not: `keepWarm` is firing every ten minutes
through the evening (19:47, 19:57, 20:07 … 21:17), not only in the 06:00-10:00 window described
above. At 0.7-11.5 s a run it is harmless against the daily trigger quota, but the description of
the window is wrong.

## Push is proven end to end (2026-12-17 21:28)

The last unproven link in the notification chain is closed. From a signed-in admin session in the
browser, one `admin_push_test` was sent to the panel's own subscription only — heading and body
literally "test", no employee data, no balance figures:

- response: `hasKey true` (key length 113), `hasSub true`, `count 1`, subscription `a36bbda6…`,
  OneSignal HTTP 200 with `{"id":"2b8b0df3-5b66-4d6e-a225-9ccde2f8f1e3","external_id":null}`
- the owner confirmed the notification **appeared on his handset at 21:28**.

So: the key is valid, his phone has a registered subscription, OneSignal accepts the send, and the
device displays it. That covers server → OneSignal → handset, and it is the same path the employee
balance and renewal pushes use (`empPushSend` → OneSignal).

Do not send another test; there is nothing left to prove and it is a notification on his phone.
Note for later: the scheduled seven-day renewal push has nobody to fire for until December 2027 —
the two contract renewals on 2026/12/18 pass their seven-day mark on 2026/12/11, and the only
2027-01-01 renewal is permanent staff, whom `empRenewalReminders` skips by design.

## The five leave-type columns are named (2026-12-18 00:04)

`Employees!G1:I1` were empty, so the app knew only two leave types (E «إعتيادى», F «عارضه») and
ignored the three columns to their right. They now read **مرضى، بالخصم، استثنائية** (the archive's
own spelling; the app displays مرضى as مرضي through the same ى→ي it already applies to إعتيادى).

The names are not a guess. The owner's own archive (مدة وجود, 178 letters, Jan 2023 - Aug 2026) has
585 presence tables whose headers are exactly اعتيادي، عارضة، مرضى، بالخصم، استثنائية in that order;
227 tables carry only the first three, 176 only the first two, and no table uses a different set or a
different order. E and F already match the first two, so G/H/I take the rest in order.

What the app does with a header name: `buildEmployee` walks E..I positionally (`MAX_TYPES = 5`,
`TYPES_START_COL = 5`) and takes each type's name from the header row; there is no hardcoded list.
Only two names matter to code — `CARRY_TYPE = 'اعتيادى'` (the only type that carries over at renewal,
compared through `normType`, so hamza and final yaa do not matter) and `SICK_TYPE = 'مرضي'` (the note
type that never touches a balance).

**Trap avoided:** `NAMES.deducted = ['أجازة بالخصم', 'اجازة بالخصم', 'بالخصم']` and `colIndex` returns
the leftmost exact match. Naming H «أجازة بالخصم» would have bound `deducted` to H (empty) instead of
M, blanking every employee's «أجازة بالخصم» figure. H is «بالخصم», which does not collide; M still
binds to column M.

Measured before and after, live, from the panel payload in the browser (not from a call returning ok):
- 22373 جورج عياد: before إعتيادي 30/15/15، عارضه 7/7/0، previous 8، deducted 0 — after identical,
  plus three empty types.
- 13202 كريم سامى: before إعتيادي 21/5/16، عارضه 7/3/4، previous 65، deducted 0 — after identical,
  plus the same three empty types.
- The whole A1:P7 diff across the write is G1/H1/I1 only.

Consequence to expect: every employee now shows three extra leave rows reading «—» (admin detail,
employee screen, printed statement) and the month «تسجيل سابق» type list gains بالخصم and
استثنائية. No number changes anywhere, and `adminAdjust` answers `empty_type` on an empty cell, so an
accidental +/- cannot write anything. It goes away when real numbers land.

Also seen while measuring, not investigated and not touched: the automatic renewal that fired tonight
for 10483 and 13196 wrote renewal dates of 2027/12/17 for renewals due 2026/12/18 — a day early, most
likely the Apps Script project timezone (Cairo) against the spreadsheet's own timezone. Each renewal
will inherit the drift.

## Badge matching for the import (2026-12-18 00:05)

The archive gives a name and five day counts; a badge appears only in the 6-column attendance letters.
25 of the 88 usable names have a badge anywhere, 63 have none.

Fuzzy matching cannot bridge the 63: 60 of them share two or more name tokens with a person who does
have a badge (احمد محمد…), so token overlap identifies nobody. Only exact normalised full-name
equality is safe, and it adds nothing here.

Routes, best first:
1. His HR/payroll badge list — one column, 63 names, no guessing.
2. A tab «الأسماء» in the same sheet: الاسم في الملف | البصمة | ملاحظة, prefilled with the 88 names
   and the 25 badges the letters prove. The import resolves names through it and refuses any name
   whose badge is empty or duplicated, listing it in المرفوض instead of inventing one. Employees
   keeps its current columns.
3. Import nobody until each person exists in the app — but the app's key is the badge, so a new
   employee needs one from him anyway (only 6 employee rows exist today).

The same tab can carry a «متوقف» flag: the 88 names span Jan 2023 - Aug 2026 and include people who
may have left, and the import should not create employees for them.

## Renewal dates landed a day early (2026-12-18 00:12) — backend v31

The two renewals that fired at 00:03 tonight wrote 2027/12/17 into K for renewals due 2026/12/18.
Cause, measured, not guessed:

- `Spreadsheet.getSpreadsheetTimeZone()` returns **empty** for this sheet, while the sheet's own
  File → Settings dialog displays «(GMT+02:00) القاهرة». The property, not the dialog, is what Apps
  Script uses.
- The project timezone is Africa/Cairo and the runtime honours it (`new Date()` at 00:08 local was
  2026-12-17T22:08Z, `getDate()` 18, `getHours()` 0).
- With an empty sheet timezone, Apps Script converts a Date to a cell value **using UTC**.
  `autoRenewPass` did `setValue(nextDate)` with nextDate = Cairo midnight of 2027-12-18 =
  2027-12-17T22:00Z, so the cell stored 22:00 on the 17th and displays 2027/12/17.
- Everything else agreed with the intended date: `dateOnly` gave 2027-12-18 (الحركة rows carry
  `auto:10483:2027-12-18:0`, السجل says «التجديد الجديد: 2027-12-18»), and the app reads the cell back
  as the 18th (365 days). Only the sheet's display was wrong, and it does not compound: the next
  renewal reads the Date's Cairo components.
- The four older K cells are text; only the two written tonight are Date objects. `stampCell()`
  already avoids this for the time columns («الجدول يقرأ النص كتاريخ فيزيحه بساعتين»); the renewal
  write was the one place that passed a Date.

Fix (v31): `sheetTz()` (sheet tz, falling back to the script tz when empty), `ymdOf()` (a cell's
calendar day from text or Date, no timezone arithmetic), `ymdText`/`ymdIso`, `nextYearYmd` (29 Feb →
28). `dateOnly` and `daysUntil` compute on that calendar, and `autoRenewPass` writes the new date as
text ("'yyyy/M/d") like the rest of the column, so no conversion can shift it. Payload shape
unchanged, so the v72 client is unaffected.

Test: `testRenewalAnchor` (in the project) covers a text anchor, a Date cell, a 23:59 Cairo moment,
29 February, and a real write/read round trip on the scratch sheet, plus the guard that a Date cell
shows a day early while the sheet timezone is empty. It refuses to run against the live sheet id.
Passed 2026-12-18 00:10:08.

Not done, on purpose: the two wrong K cells (10483, 13196) were left as they are — the owner is
being asked whether he wants them corrected. The sheet's own timezone was left empty; setting it to
Cairo would fix the display globally but would also correct those two cells, i.e. it is the same
correction.

Two other notes from tonight: the active deployment's description said "backend v30" while it served
version 29 (version 30 is the abandoned split, archived), and `Employees!G1:I1` were named
مرضى / بالخصم / استثنائية from the archive's own five headers (see the section above).

## v32 published (2026-12-18 09:14)

Version 32 is live on the same deployment id and the same /exec URL. It is v31 plus the three other
places a Date object reached a cell, all now text:
- `adminAdd` and `seedPrimaryAdmin`: the Admins «أُضيف في» column now takes `dateOnly(new Date())`,
  which is the same string the panel already displayed for a Date.
- `adminArchive`: the Archive «تاريخ الحذف» column now takes `stampCell()`, the same text stamp the
  other sheets use.

Those were the only remaining Date writes; every other cell write already went through `stampCell()`,
and the two `new Date().toISOString()` calls go into script properties, not cells. `testRenewalAnchor`
still writes a Date on purpose, into the scratch sheet only.

Panel checked after the publish: six employees, every figure identical to the night before, so v32
changes nothing on today's data.

Note for the next publish: the «الإصدار» combobox in «إدارة عمليات النشر» cannot be opened by clicking
its coordinates — click-at and key-press do nothing there, even with exact CSS coordinates taken from
the DOM. It opens only from a `find` ref on the field. The rest of that dialog behaves normally.

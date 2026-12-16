/**
 * رصيد الإجازات - مترو الأنفاق
 * ربط التطبيق بجدول Google Sheets (ورقة Employees)
 * A البصمة | B الاسم | C كلمة المرور | D محظور | E-I أنواع الإجازات
 * J الموبايل | K تاريخ التجديد | L الرصيد السابق | M أجازة بالخصم | N نوع التعاقد
 */

var SHEET_NAME = 'Employees';
var SPREADSHEET_ID = '1NT-XOHfK2MpMTk6hi-_MMFRox6IeNv1QZMGpgUxi_xE';
var MIN_CODE_LENGTH = 4;
// كود المسؤول أطول: بيتكتب على الموبايل مرة كل فترة، و٦ خانات حد أدنى معقول.
var MIN_ADMIN_CODE_LENGTH = 6;
var MAX_ATTEMPTS = 3;
var LOCK_MINUTES = 15;
var MAX_TYPES = 5;
var ADMINS_SHEET = 'Admins';
var ARCHIVE_SHEET = 'Archive';
var LOG_SHEET = 'السجل';
var ADMINS_HEADER = ['الاسم', 'كلمة المرور', 'مفعّل', 'أساسي', 'أُضيف في'];
var LOG_HEADER = ['الوقت', 'المسؤول', 'العملية', 'على مين', 'التفاصيل'];
var SIGNIN_SHEET = 'الدخول';
var SIGNIN_HEADER = ['الوقت', 'البصمة', 'الاسم'];
var MOVES_SHEET = 'الحركة';
var MOVES_HEADER = ['الوقت', 'الشهر', 'البصمة', 'الاسم', 'النوع', 'الأيام', 'المستهلك', 'السبب', 'بواسطة', 'المرجع', 'البيان'];
var MOVE_REF_COL = 10;
var MOVE_NOTE_COL = 11;
var NOTE_CAUSE = 'ملاحظة';
var BACKFILL_CAUSE = 'سجل سابق';
var SICK_TYPE = 'مرضي';
var TYPES_START_COL = 5;
var SETUP_PROTECTION = 'أعمدة الإجازات E:I';

var POS = { id: 0, name: 1, pass: 2, blocked: 3, mobile: 9, renewal: 10, previous: 11, deducted: 12, contract: 13, title: -1, badge: -1, badgeColor: -1 };
var NAMES = {
  id: ['البصمة'],
  name: ['الاسم'],
  pass: ['كلمة المرور'],
  blocked: ['محظور'],
  mobile: ['الموبايل', 'رقم الموبايل'],
  renewal: ['تاريخ التجديد'],
  previous: ['الرصيد السابق', 'رصيد سابق'],
  deducted: ['أجازة بالخصم', 'اجازة بالخصم', 'بالخصم'],
  contract: ['نوع التعاقد'],
  title: ['المسمى الوظيفي', 'المسمى الوظيفى', 'المسمى', 'الوظيفة'],
  badge: ['الشارة', 'شارة', 'التصنيف'],
  badgeColor: ['لون الشارة', 'لون شارة', 'شارة اللون']
};

function doGet() {
  return jsonResponse({ status: 'ok', service: 'metro-leaves' });
}

// حد بسيط لعدد الطلبات قبل أي قراءة للجدول: طلبات كتير في الدقيقة = رفض سريع بلا تكلفة
function overRate() {
  try {
    var cache = CacheService.getScriptCache();
    var n = Number(cache.get('rl') || 0);
    if (n >= 150) return true;
    cache.put('rl', String(n + 1), 60);
  } catch (err) {}
  return false;
}

function issueToken(id, emp) {
  var token = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  try { CacheService.getScriptCache().put('t:' + token, JSON.stringify({ id: id, emp: emp }), 21600); } catch (err) {}
  return token;
}

function resumeByToken(token) {
  if (!token) return null;
  try {
    var raw = CacheService.getScriptCache().get('t:' + String(token));
    return raw ? JSON.parse(raw) : null;
  } catch (err) { return null; }
}

function doPost(e) {
  try {
    if (overRate()) return jsonResponse({ status: 'busy' });
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(req.action || 'login');
    maybeAutoRenew();
    if (action === 'emp_push_sub') {
      var who2 = resumeByToken(req.token);
      if (!who2) return jsonResponse({ status: 'expired' });
      var sub2 = String(req.subId == null ? '' : req.subId).trim();
      if (sub2.length < 8) return jsonResponse({ status: 'error' });
      empSubSet(who2.emp.id, sub2);
      try { logAction({ name: who2.emp.name }, 'تفعيل تنبيهات الموظف', who2.emp.name + ' (' + who2.emp.id + ')', sub2.slice(0, 8) + '…'); } catch (err) {}
      return jsonResponse({ status: 'ok' });
    }
    if (action === 'resume') {
      var hit = resumeByToken(req.token);
      if (!hit) return jsonResponse({ status: 'expired' });
      return jsonResponse({ status: 'ok', employee: hit.emp, changes: null, resumed: true });
    }
    if (action.indexOf('admin_') === 0) {
      var who = adminAuth(req.adminCode);
      if (!who) return jsonResponse({ status: 'wrong_admin' });
      if (action === 'admin_list') return adminList();
      if (action === 'admin_set_password') return adminSetPassword(req, who);
      if (action === 'admin_set_mobile') return adminSetMobile(req, who);
      if (action === 'admin_unlock') return adminUnlock(req, who);
      if (action === 'admin_block') return adminBlock(req, who);
      if (action === 'admin_archive') return adminArchive(req, who);
      if (action === 'admin_adjust') return adminAdjust(req, who);
      if (action === 'admin_admins') return adminAdmins(who);
      if (action === 'admin_add') return adminAdd(req, who);
      if (action === 'admin_set_code') return adminSetCode(req, who);
      if (action === 'admin_disable') return adminDisable(req, who);
      if (action === 'admin_remove') return adminRemove(req, who);
      if (action === 'admin_log') return adminLog(who);
      if (action === 'admin_activity') return adminActivity(who);
      if (action === 'admin_push_sub') return adminPushSub(req);
      if (action === 'admin_push_key') return adminPushKey(req);
      if (action === 'admin_push_test') return adminPushTest(req);
      if (action === 'admin_setup') return adminSetup(who);
      if (action === 'admin_month') return adminMonth(who, req);
      if (action === 'admin_note') return adminNote(req, who);
      if (action === 'admin_backfill') return adminBackfill(req, who);
      if (action === 'admin_ping') return adminPing(who, req);
      return jsonResponse({ status: 'unknown_action' });
    }
    return employeeAction(req, action);
  } catch (err) {
    return jsonResponse({ status: 'error', message: String(err) });
  }
}

// ----------------------------- helpers

function latinDigits(value) {
  var map = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
  return String(value == null ? '' : value).replace(/[٠-٩۰-۹]/g, function (d) { return map[d] || d; });
}

function digitsOnly(value) {
  return latinDigits(value).replace(/[^0-9]/g, '');
}

function sameNumber(a, b) {
  var x = digitsOnly(a);
  var y = digitsOnly(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return x.length >= 9 && y.length >= 9 && x.slice(-9) === y.slice(-9);
}

function makeSalt() {
  return 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
}

function hashCode(code, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + String(code), Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    var h = b.toString(16);
    out += h.length === 1 ? '0' + h : h;
  }
  return out;
}

// الخلية تحمل "الملح:البصمة" فقط، ولا يُحفظ الكود نفسه في أي مكان
function storeCode(code) {
  var salt = makeSalt();
  return salt + ':' + hashCode(code, salt);
}

function codeMatches(stored, code) {
  var parts = String(stored || '').split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (String(code == null ? '' : code).trim() === '') return false;
  return hashCode(String(code).trim(), parts[0]) === parts[1];
}

// الوقت كما هو في ساعة المشروع نفسها، بلا تحويل مناطق قد يزيح الساعة ساعتين
function stampNow(when) {
  var d = when || new Date();
  return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

// الجدول يقرأ النص كتاريخ فيزيحه بساعتين؛ نخزّنه نصاً صريحاً فيبقى كما كتبناه
function stampCell(value) { return "'" + stampNow(value); }

function stampText(value) {
  if (value instanceof Date) return stampNow(value);
  return cellText(value);
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return dateOnly(value);
  return String(value).trim();
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function dateOnly(value) {
  if (!value) return '';
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function daysUntil(value) {
  if (!value) return null;
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  var today = new Date();
  var a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  var b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86400000);
}

function colIndex(header, names, fallback) {
  for (var i = 0; i < names.length; i++) {
    for (var c = 0; c < header.length; c++) {
      if (String(header[c] || '').trim() === names[i]) return c;
    }
  }
  return fallback;
}

function columnMap(header) {
  var map = {};
  for (var key in POS) {
    if (POS.hasOwnProperty(key)) map[key] = colIndex(header, NAMES[key] || [], POS[key]);
  }
  return map;
}

function readSheet() {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  var values = sheet.getDataRange().getValues();
  var header = values.length ? values[0] : [];
  return { sheet: sheet, values: values, header: header, cols: columnMap(header) };
}

function isBlocked(value) {
  var t = String(value == null ? '' : value).trim().toUpperCase();
  return value === true || t === 'TRUE' || t === 'نعم' || t === '1';
}

// اسم النوع زي ما هو مكتوب عند صاحب الشغل: «اعتيادي» بياء، مش ألف مقصورة
function displayType(name) {
  return String(name == null ? '' : name).replace(/\u0649/g, '\u064A');
}

function buildEmployee(row, cols, header) {
  if (!row) return null;
  var id = digitsOnly(row[cols.id]);
  if (!id) return null;
  var leaves = [];
  for (var i = 0; i < MAX_TYPES; i++) {
    var c = TYPES_START_COL - 1 + i;
    var typeName = displayType(cellText(header[c]));
    // خلية اتقرأت تاريخ (زي 21/5/16) ما تكسرش الصف: نعلّمها ونعرضها كتحتاج تصحيح
    var badCell = (row[c] instanceof Date);
    var raw = badCell ? '' : cellText(row[c]);
    if (!typeName && !raw) continue;
    var parts = raw.split('/');
    var total = String(parts[0] == null ? '' : parts[0]).trim();
    var remaining = String(parts[2] == null ? '' : parts[2]).trim();
    var used = String(parts[1] == null ? '' : parts[1]).trim();
    var nTotal = Number(latinDigits(total));
    var nRemain = Number(latinDigits(remaining));
    if (total !== '' && remaining !== '' && !isNaN(nTotal) && !isNaN(nRemain)) {
      used = String(nTotal - nRemain);
    }
    leaves.push({ type: typeName || 'إجازة', total: total, used: used, remaining: remaining, invalid: badCell });
  }
  return {
    id: id,
    name: cellText(row[cols.name]),
    mobile: digitsOnly(row[cols.mobile]),
    lastUpdated: new Date().toLocaleDateString('ar-EG'),
    renewalDate: dateOnly(row[cols.renewal]),
    renewalInDays: daysUntil(row[cols.renewal]),
    previousBalance: cellText(row[cols.previous]),
    deducted: cellText(row[cols.deducted]),
    contractType: cellText(row[cols.contract]),
    title: cols.title >= 0 ? cellText(row[cols.title]) : '',
    badge: cols.badge >= 0 ? cellText(row[cols.badge]) : '',
    badgeColor: cols.badgeColor >= 0 ? cellText(row[cols.badgeColor]) : '',
    leaves: leaves,
    blocked: isBlocked(row[cols.blocked]),
    hasPassword: !!cellText(row[cols.pass])
  };
}

function findRow(book, key) {
  var k = digitsOnly(key);
  if (!k) return null;
  for (var r = 1; r < book.values.length; r++) {
    var row = book.values[r];
    var fid = digitsOnly(row[book.cols.id]);
    if (fid && fid === k) return { index: r, values: row, cols: book.cols };
    var mob = digitsOnly(row[book.cols.mobile]);
    if (mob && sameNumber(mob, k)) return { index: r, values: row, cols: book.cols };
  }
  return null;
}

// الموبايل اللي بيكتبه الموظف بنفسه: أرقام بس، ونقبل ٠١٠... أو ٢٠١٠... أو +٢٠١٠...
function normalizeMobile(value) {
  var d = digitsOnly(value);
  if (!d) return '';
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.indexOf('20') === 0 && d.length >= 12) d = '0' + d.slice(2);
  if (d.length < 9 || d.length > 15) return '';
  return d;
}

// مين صاحب الرقم ده في الشيت، غير الصف اللي بنتكلم عنه؟
function mobileOwnerId(book, exceptIndex, mobile) {
  var target = digitsOnly(mobile);
  if (!target) return '';
  for (var r = 1; r < book.values.length; r++) {
    if (r === exceptIndex) continue;
    var m = digitsOnly(book.values[r][book.cols.mobile]);
    if (!m) continue;
    if (sameNumber(m, target)) return digitsOnly(book.values[r][book.cols.id]) || 'x';
  }
  return '';
}

/* أول دخول: البصمة بتربط الموبايل بالحساب.
   - البصمة بس هي اللي تعرّف صاحب الحساب (أو الموبايل لو الصف قديم وفيه موبايل من الإدارة).
   - لو الخانة فيها موبايل أصلاً (صف قديم) لازم يكتب هو نفسه، وما بنكتبش فوقه.
   - لو الخانة فاضية: بنسجّل الموبايل اللي كتبه، ونرفض لو مسجّل لبصمة تانية. */
function checkFirstEntry(book, row, req) {
  var entered = digitsOnly(req.id);
  var finger = digitsOnly(row.values[row.cols.id]);
  var registered = digitsOnly(row.values[row.cols.mobile]);
  if (!entered || !finger) return { ok: false };
  var idOk = (entered === finger) || (registered && sameNumber(registered, entered));
  if (!idOk) return { ok: false };
  var typed = normalizeMobile(req.mobile);
  if (!typed) return { ok: false, badMobile: true };
  if (registered) return sameNumber(registered, typed) ? { ok: true, register: false } : { ok: false };
  if (mobileOwnerId(book, row.index, typed)) return { ok: false, taken: true };
  return { ok: true, register: true, mobile: typed };
}

// ---------------- المحاولات والقفل وسجل آخر أرقام رآها الشخص
// تُحفظ في خصائص المشروع (PropertiesService) لا في الجدول: لا نضيف أعمدة لورقته،
// وتبقى مع كل نشر جديد، ويمسحها زر الفتح من لوحة المسؤول.

function props() { return PropertiesService.getScriptProperties(); }
function attemptKey(id) { return 'att:' + id; }
function lockKey(id) { return 'lock:' + id; }
function seenKey(id) { return 'seen:' + id; }

function isLocked(id) {
  var p = props();
  var raw = p.getProperty(lockKey(id));
  if (!raw) return false;
  var at = Number(raw);
  if (!at || isNaN(at)) { clearLock(id); return false; }
  if (Date.now() - at >= LOCK_MINUTES * 60000) { clearLock(id); return false; }
  return true;
}

function clearLock(id) {
  var p = props();
  p.deleteProperty(lockKey(id));
  p.deleteProperty(attemptKey(id));
}

function registerFailure(id) {
  var lock = LockService.getScriptLock();
  var locked = false;
  var n = 0;
  try {
    lock.waitLock(10000);
    var p = props();
    n = Number(p.getProperty(attemptKey(id)) || 0) + 1;
    if (n >= MAX_ATTEMPTS) {
      p.setProperty(lockKey(id), String(Date.now()));
      p.setProperty(attemptKey(id), '0');
      locked = true;
    } else {
      p.setProperty(attemptKey(id), String(n));
    }
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
  return { locked: locked, attempts: n };
}

// كل محاولة فاشلة تُسجَّل في السجل، ولوحة التحكم هي المكان الذي يراها فيه المسؤول
function recordFailure(emp, id, attempts) {
  try {
    logAction({ name: 'النظام' }, 'محاولة دخول فاشلة', emp.name + ' (' + id + ')', 'المحاولة ' + attempts + ' من ' + MAX_ATTEMPTS);
  } catch (err) {}
  try {
    pushSend('محاولة دخول غير ناجحة', 'محاولة دخول غير ناجحة على بانل الإجازات');
  } catch (err) {}
}

function employeeAction(req, action) {
  var book = readSheet();
  var row = findRow(book, req.id);
  // نفس الرد للرقم الغلط والرقم غير الموجود: لا نكشف من المسجّل ومن ليس كذلك
  if (!row) return jsonResponse({ status: 'wrong_password' });
  var id = digitsOnly(row.values[row.cols.id]);
  if (isBlocked(row.values[row.cols.blocked])) return jsonResponse({ status: 'blocked' });
  var saved = cellText(row.values[row.cols.pass]);

  if (action === 'set_password') {
    if (saved) return jsonResponse({ status: 'already_set' });
    if (isLocked(id)) return jsonResponse({ status: 'locked' });
    var next = String(req.newPassword == null ? '' : req.newPassword).trim();
    if (next.length < MIN_CODE_LENGTH) return jsonResponse({ status: 'weak_password' });
    // المحاولة الغلط في أول دخول بتتحسب زي الكود الغلط، عشان مفيش قايمة أرقام نتأكد منها
    var check = checkFirstEntry(book, row, req);
    if (!check.ok) {
      var fail = registerFailure(id);
      try { recordFailure(buildEmployee(row.values, row.cols, book.header) || { name: '' }, id, fail.attempts); } catch (err) {}
      if (check.taken) return jsonResponse({ status: 'mobile_taken' });
      if (check.badMobile) return jsonResponse({ status: 'bad_mobile' });
      return jsonResponse({ status: fail.locked ? 'locked' : 'wrong_password' });
    }
    // القفل هنا يمنع اتنين يسجّلوا نفس البصمة في نفس اللحظة
    var scriptLock = LockService.getScriptLock();
    var gotLock = false;
    try { gotLock = scriptLock.tryLock(15000); } catch (err) { gotLock = false; }
    if (!gotLock) return jsonResponse({ status: 'busy' });
    try {
      book = readSheet();
      row = findRow(book, req.id);
      if (!row) return jsonResponse({ status: 'wrong_password' });
      id = digitsOnly(row.values[row.cols.id]);
      if (cellText(row.values[row.cols.pass])) return jsonResponse({ status: 'already_set' });
      if (isBlocked(row.values[row.cols.blocked])) return jsonResponse({ status: 'blocked' });
      if (isLocked(id)) return jsonResponse({ status: 'locked' });
      var again = checkFirstEntry(book, row, req);
      if (!again.ok) return jsonResponse({ status: again.taken ? 'mobile_taken' : 'wrong_password' });
      if (again.register) {
        // الشرطة العليا تخلي الخانة نص، وإلا Sheets يبلع الصفر اللي في أول الرقم
        book.sheet.getRange(row.index + 1, row.cols.mobile + 1).setValue("'" + again.mobile);
        row.values[row.cols.mobile] = again.mobile;
      }
      var stored = storeCode(next);
      book.sheet.getRange(row.index + 1, row.cols.pass + 1).setValue(stored);
      row.values[row.cols.pass] = stored;
      clearLock(id);
      var freshEmp = buildEmployee(row.values, row.cols, book.header);
      return jsonResponse({ status: 'ok', employee: freshEmp, changes: null, token: issueToken(id, freshEmp) });
    } finally {
      try { scriptLock.releaseLock(); } catch (err) {}
    }
  }

  if (!saved) {
    // مفيش كود لسه: البصمة كفاية نوصل لخطوة إنشاء الرقم السري، والموبايل بيتسجل هناك
    var enteredId = digitsOnly(req.id);
    var finger = digitsOnly(row.values[row.cols.id]);
    var registeredMobile = digitsOnly(row.values[row.cols.mobile]);
    var idOk = (enteredId === finger) || (registeredMobile && sameNumber(registeredMobile, enteredId));
    if (!idOk) return jsonResponse({ status: 'wrong_password' });
    return jsonResponse({ status: 'setup_required', name: cellText(row.values[row.cols.name]) });
  }

  if (isLocked(id)) return jsonResponse({ status: 'locked' });

  if (!codeMatches(saved, req.password)) {
    var fail = registerFailure(id);
    try { recordFailure(buildEmployee(row.values, row.cols, book.header) || { name: '' }, id, fail.attempts); } catch (err) {}
    return jsonResponse({ status: fail.locked ? 'locked' : 'wrong_password' });
  }

  clearLock(id);
  var emp = buildEmployee(row.values, row.cols, book.header);
  var changes = null;
  var p = props();
  var seenRaw = p.getProperty(seenKey(id));
  if (seenRaw) {
    try { changes = diffSnapshot(JSON.parse(seenRaw), emp); } catch (err) { changes = null; }
  }
  try { p.setProperty(seenKey(id), JSON.stringify(snapshotOf(emp))); } catch (err) {}
  try {
    ensureSheet(SIGNIN_SHEET, SIGNIN_HEADER).appendRow([
      stampCell(), id, emp.name
    ]);
    bumpRev();
  } catch (err) {}
  try {
    pushSend('نشاط دخول جديد', 'نشاط دخول جديد على بانل الإجازات');
  } catch (err) {}
  // إشعار التجديد: يتعرض مرة واحدة بس، وبعدها يتمسح
  var notice = null;
  try {
    var rawNote = p.getProperty(RENEW_NOTE_KEY + id);
    if (rawNote) {
      notice = JSON.parse(rawNote);
      p.deleteProperty(RENEW_NOTE_KEY + id);
    }
  } catch (e) { notice = null; }
  return jsonResponse({ status: 'ok', employee: emp, changes: changes, token: issueToken(id, emp), renewNotice: notice });
}

// ----------------------------- التنبيهات على الهاتف
var OS_APP_ID = 'f59aa5fd-b2e0-4ccc-b761-94042d3057e9';
var OS_SITE = 'https://abwmatthew.github.io/metro-leaves/';
var OS_SUB_KEY = 'os:sub';
var OS_API_KEY = 'os:key';

// القيمة القديمة كانت معرّف واحد؛ بقت قائمة JSON، وبنقرأ الاتنين.
function pushSubList() {
  var raw = '';
  try { raw = props().getProperty(OS_SUB_KEY) || ''; } catch (e) { return []; }
  raw = String(raw).trim();
  if (!raw) return [];
  if (raw.charAt(0) === '[') {
    try {
      var arr = JSON.parse(raw);
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var v = String(arr[i] == null ? '' : arr[i]).trim();
        if (v && out.indexOf(v) < 0) out.push(v);
      }
      return out;
    } catch (e) { return []; }
  }
  return [raw];
}

function pushSubId() {
  var list = pushSubList();
  return list.length ? list[0] : '';
}

function pushSend(heading, message) {
  try {
    var subs = pushSubList();
    if (!subs.length) return false;
    var key = props().getProperty(OS_API_KEY);
    if (!key) return false;
    var res = UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Key ' + key },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        app_id: OS_APP_ID,
        include_subscription_ids: subs,
        target_channel: 'push',
        headings: { en: heading, ar: heading },
        contents: { en: message, ar: message },
        url: OS_SITE
      })
    });
    return res.getResponseCode() === 200;
  } catch (err) {
    return false;
  }
}

function adminPushSub(req) {
  var sub = String(req.subId == null ? '' : req.subId).trim();
  if (sub.length < 8) return jsonResponse({ status: 'error' });
  var list = pushSubList();
  var added = list.indexOf(sub) < 0;
  if (added) {
    list.push(sub);
    if (list.length > 10) list = list.slice(list.length - 10);
  }
  props().setProperty(OS_SUB_KEY, JSON.stringify(list));
  try { logAction({ name: 'النظام' }, 'تفعيل تنبيهات الهاتف', String(req.ua == null ? '' : req.ua).slice(0, 60), sub.slice(0, 8) + '… (' + list.length + ')'); } catch (err) {}
  return jsonResponse({ status: 'ok', sub: sub.slice(0, 8), count: list.length, added: added });
}

// ================= تنبيهات الموظفين =================
// اشتراك واحد لكل موظف على جهازه، متخزّن على رقم بصمته.
// منفصل تماماً عن اشتراكات البانل: ولا واحد بيقرأ أو بيكتب على التاني.
var EMP_SUB_PREFIX = 'empsub:';

function empSubGet(id) {
  try { return String(props().getProperty(EMP_SUB_PREFIX + digitsOnly(id)) || '').trim(); } catch (e) { return ''; }
}

function empSubSet(id, sub) {
  props().setProperty(EMP_SUB_PREFIX + digitsOnly(id), String(sub).trim());
}

// بيبعت لشخص واحد بس. مافيش اشتراك = يتخطى بصمت، ومفيش بث لأي حد تاني.
function empPushSend(id, heading, message) {
  var sub = empSubGet(id);
  if (!sub) return false;
  var key = props().getProperty(OS_API_KEY);
  if (!key) return false;
  try {
    var res = UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Key ' + key },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        app_id: OS_APP_ID,
        include_subscription_ids: [sub],
        target_channel: 'push',
        headings: { en: heading, ar: heading },
        contents: { en: message, ar: message },
        url: OS_SITE
      })
    });
    return res.getResponseCode() === 200;
  } catch (err) {
    return false;
  }
}

// تنبيه رصيد: واحد لكل تغيير، لصاحب الرصيد بس، ومن غير أي أرقام على شاشة القفل.
// التفاصيل جوه التطبيق. مافيش اشتراك = يتخطى بصمت.
function notifyBalanceChanged(id) {
  try { return empPushSend(digitsOnly(id), 'تم تحديث رصيد إجازاتك', 'افتح التطبيق لمعرفة التفاصيل.'); } catch (e) { return false; }
}

// تنبيه الأسبوع اللي قبل التجديد. بيتشغّل مرة كل يوم من مؤقّت، مش من فتح التطبيق.
function empRenewalReminders() {
  var book = readSheet();
  var sent = 0;
  for (var r = 1; r < book.values.length; r++) {
    var row = book.values[r];
    var emp = buildEmployee(row, book.cols, book.header);
    if (!emp || !emp.renewalDate) continue;
    var left = daysUntil(row[book.cols.renewal]);
    if (left !== 7) continue;
    if (isPermanentContract(emp)) continue;
    var when = formatDateShort(row[book.cols.renewal]);
    if (empPushSend(emp.id, 'تجديد العقد', 'فاضل أسبوع على تجديد عقدك — يوم ' + when + '. متنساش تروح تجدد.')) sent++;
  }
  return { sent: sent };
}

// مؤقّت يومي للتنبيه. بيتثبّت مرة واحدة، ولو موجود مايتعملش تاني.
function ensureReminderTrigger() {
  try {
    var tr = ScriptApp.getProjectTriggers();
    for (var i = 0; i < tr.length; i++) {
      if (tr[i].getHandlerFunction() === 'empRenewalReminders') return false;
    }
    ScriptApp.newTrigger('empRenewalReminders').timeBased().atHour(20).everyDays(1).create();
    return true;
  } catch (e) { return false; }
}

function formatDateShort(value) {
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return cellText(value);
  return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
}

function adminPushTest(req) {
  var subs = pushSubList();
  var key = props().getProperty(OS_API_KEY) || '';
  var out = { status: 'ok', hasKey: key.length > 0, keyLen: key.length, hasSub: subs.length > 0, count: subs.length, sub: subs.length ? subs[0].slice(0, 8) + '…' : '' };
  if (!key) return jsonResponse(out);
  try {
    var res = UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Key ' + key },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        app_id: OS_APP_ID,
        include_subscription_ids: subs.length ? subs : ['00000000-0000-0000-0000-000000000000'],
        target_channel: 'push',
        headings: { en: 'test' },
        contents: { en: 'test' }
      })
    });
    out.code = res.getResponseCode();
    out.body = String(res.getContentText()).slice(0, 300);
  } catch (err) {
    out.code = -1;
    out.body = String(err).slice(0, 200);
  }
  return jsonResponse(out);
}

function adminPushKey(req) {
  var key = String(req.key == null ? '' : req.key).trim();
  if (key.length < 20) return jsonResponse({ status: 'error' });
  props().setProperty(OS_API_KEY, key);
  return jsonResponse({ status: 'ok' });
}

// ----------------------------- سجل الحركة الشهري
// كل تغيير على رصيد يُكتب صفاً واحداً هنا: مين، أي نوع، كام يوم، وليه.
// الصفوف تُكتب مرة واحدة فقط: المرجع الفريد يمنع التكرار لو تكرر نفس الطلب.

// رقم يتغيّر مع كل كتابة: البانل يسأل عنه وحده فلا نقرأ الجداول كل ٢٠ ثانية
function bumpRev() {
  try {
    var p = PropertiesService.getScriptProperties();
    var n = Number(p.getProperty('rev') || 0) + 1;
    p.setProperty('rev', String(n));
    return n;
  } catch (e) { return 0; }
}

function adminPing(who, req) {
  var rev = 0;
  try { rev = Number(PropertiesService.getScriptProperties().getProperty('rev') || 0); } catch (e) {}
  return jsonResponse({ status: 'ok', rev: rev, changed: String(req.rev == null ? '' : req.rev) !== String(rev) });
}

function monthKey(when) {
  var d = when || new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
}

function movesSheet() {
  var sheet = ensureSheet(MOVES_SHEET, MOVES_HEADER);
  var head = sheet.getRange(1, 1, 1, MOVES_HEADER.length).getValues()[0];
  for (var i = 0; i < MOVES_HEADER.length; i++) {
    if (cellText(head[i]) !== MOVES_HEADER[i]) sheet.getRange(1, i + 1).setValue(MOVES_HEADER[i]);
  }
  return sheet;
}

function moveExists(ref) {
  if (!ref) return false;
  var sheet = movesSheet();
  var last = sheet.getLastRow();
  if (last < 2) return false;
  var vals = sheet.getRange(2, MOVE_REF_COL, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) if (cellText(vals[i][0]) === ref) return true;
  return false;
}

function appendMove(who, empId, empName, typeName, days, used, cause, ref, month, note) {
  var lock = LockService.getScriptLock();
  var owned = false;
  try { owned = lock.hasLock(); } catch (e) {}
  if (!owned) { try { lock.waitLock(10000); } catch (e) {} }
  try {
    if (ref && moveExists(ref)) return false;
    movesSheet().appendRow([
      stampCell(), "'" + (month || monthKey(new Date())), String(empId), String(empName),
      String(typeName), String(days), String(used), String(cause),
      String(who && who.name ? who.name : 'النظام'), ref || '', String(note == null ? '' : note).slice(0, 160)
    ]);
    return true;
  } finally {
    if (!owned) { try { lock.releaseLock(); } catch (e) {} }
  }
}

// مرضي مش رصيد: بيتسجل ملاحظة على الشخص في شهر معيّن، ومش بيلمس أي خلية أرصدة
function adminNote(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var days = Number(latinDigits(String(req.days == null ? '' : req.days).trim()));
  if (isNaN(days) || days <= 0 || days > 366) return jsonResponse({ status: 'bad_days' });
  var month = String(req.month == null ? '' : req.month).trim();
  if (!/^[0-9]{4}-[0-9]{2}$/.test(month)) month = monthKey(new Date());
  var ref = req.reqId ? 'note:' + String(req.reqId).slice(0, 60) : '';
  if (ref && moveExists(ref)) return jsonResponse({ status: 'ok', duplicate: true, month: month });
  var id = digitsOnly(row.values[row.cols.id]);
  var name = cellText(row.values[row.cols.name]);
  appendMove(who, id, name, SICK_TYPE, String(days), '0', NOTE_CAUSE, ref, month);
  try { logAction(who, 'ملاحظة مرضى', name + ' (' + id + ')', month + ': ' + days); } catch (err) {}
  return jsonResponse({ status: 'ok', month: month, days: days });
}

// نفس الواقعة مسجّلة قبل كده؟ نفس الشخص والنوع والشهر والأيام
function backfillExists(empId, typeName, month, days) {
  var sheet = movesSheet();
  var last = sheet.getLastRow();
  if (last < 2) return false;
  var rows = sheet.getRange(2, 1, last - 1, MOVES_HEADER.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (cellText(r[7]) !== BACKFILL_CAUSE) continue;
    if (digitsOnly(r[2]) !== empId) continue;
    var m = (r[1] instanceof Date) ? monthKey(r[1]) : cellText(r[1]);
    if (m !== month) continue;
    if (cellText(r[4]) !== typeName) continue;
    if (String(Number(latinDigits(cellText(r[6])))) !== String(Number(days))) continue;
    return true;
  }
  return false;
}

// تسجيل واقعة في شهر فات: بتتكتب في السجل فقط، ومش بتلمس أي خلية أرصدة
function adminBackfill(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var month = String(req.month == null ? '' : req.month).trim();
  if (!/^[0-9]{4}-[0-9]{2}$/.test(month)) return jsonResponse({ status: 'bad_month' });
  if (month >= monthKey(new Date())) return jsonResponse({ status: 'not_past' });
  var days = Number(latinDigits(String(req.days == null ? '' : req.days).trim()));
  if (isNaN(days) || days <= 0 || days > 366) return jsonResponse({ status: 'bad_days' });
  var typeName = String(req.type == null ? '' : req.type).trim().slice(0, 40) || 'إجازة';
  var note = String(req.note == null ? '' : req.note).trim().slice(0, 160);
  var id = digitsOnly(row.values[row.cols.id]);
  var name = cellText(row.values[row.cols.name]);
  if (backfillExists(id, typeName, month, days)) return jsonResponse({ status: 'duplicate' });
  var ref = req.reqId ? 'back:' + String(req.reqId).slice(0, 60) : '';
  appendMove(who, id, name, typeName, String(days), String(days), BACKFILL_CAUSE, ref, month, note);
  try { logAction(who, 'تسجيل سابق', name + ' (' + id + ')', month + ': ' + typeName + ' ' + days + (note ? ' - ' + note : '')); } catch (err) {}
  return jsonResponse({ status: 'ok', month: month, days: days, type: typeName });
}

function adminMonth(who, req) {
  var month = String(req.month == null ? '' : req.month).trim();
  if (!/^[0-9]{4}-[0-9]{2}$/.test(month)) month = monthKey(new Date());
  var sheet = movesSheet();
  var last = sheet.getLastRow();
  var rows = last > 1 ? sheet.getRange(2, 1, last - 1, MOVES_HEADER.length).getValues() : [];
  var months = {};
  var map = {};
  var order = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    // الخلية قد تعود تاريخاً لو قرأها الجدول كذلك؛ نحوّلها دائماً إلى YYYY-MM
    var m = (r[1] instanceof Date) ? monthKey(r[1]) : cellText(r[1]);
    if (!m) continue;
    months[m] = true;
    if (m !== month) continue;
    var id = digitsOnly(r[2]);
    if (!id) continue;
    if (!map[id]) { map[id] = { id: id, name: cellText(r[3]), types: [], taken: 0, recorded: 0, notes: [], moves: [] }; order.push(id); }
    var type = cellText(r[4]);
    var nDays = Number(latinDigits(cellText(r[5]))) || 0;
    var nUsed = Number(latinDigits(cellText(r[6]))) || 0;
    var cause = cellText(r[7]);
    map[id].moves.push({
      at: stampText(r[0]), type: type, days: nDays, used: nUsed, cause: cause,
      by: cellText(r[8]), note: cellText(r[10])
    });
    if (cause === NOTE_CAUSE) {
      map[id].notes.push({ type: type, days: nDays, note: cellText(r[10]) });
    } else {
      var hit = null;
      for (var k = 0; k < map[id].types.length; k++) if (map[id].types[k].type === type) hit = map[id].types[k];
      if (!hit) { hit = { type: type, days: 0, recorded: 0 }; map[id].types.push(hit); }
      if (cause === BACKFILL_CAUSE) { hit.recorded += nUsed; map[id].recorded += nUsed; }
      else { hit.days += nUsed; }
      map[id].taken += nUsed;
    }
  }
  // كل الموظفين الحاليين يظهروا، حتى اللي مأخدش ولا يوم في الشهر ده
  var book = readSheet();
  for (var r2 = 1; r2 < book.values.length; r2++) {
    var emp = buildEmployee(book.values[r2], book.cols, book.header);
    if (!emp) continue;
    if (!map[emp.id]) { map[emp.id] = { id: emp.id, name: emp.name, types: [], taken: 0, recorded: 0, notes: [] }; order.push(emp.id); }
  }
  var list = [];
  for (var j = 0; j < order.length; j++) list.push(map[order[j]]);
  list.sort(function (a, b) { return (b.taken - a.taken) || String(a.name).localeCompare(String(b.name)); });
  var keys = [];
  for (var mk in months) if (months.hasOwnProperty(mk)) keys.push(mk);
  keys.sort();
  keys.reverse();
  if (keys.indexOf(month) < 0) keys.unshift(month);
  return jsonResponse({ status: 'ok', month: month, months: keys, employees: list });
}

// ----------------------------- التجديد التلقائي
// التجديد بيحصل لوحده في تاريخ التجديد: مافيش زر. المحرك بيشتغل أول مرة في اليوم
// أي طلب يفتح فيه حد التطبيق (مفيش مشغّلات جديدة ولا أذونات جديدة).
// قاعدة الترحيل زي ما صاحب النظام قالها بالأرقام (أحمد شلبي: 22 + 7 = 29):
//   اعتيادى: المتبقي كله بيتضاف على «رصيد سابق» الموجود، وبعدين الخلية تبدأ
//            بالمستحق كامل (total/0/total) — يعني المتبقي الجديد = المستحق.
//   أي نوع تاني (عارضه): ما يتحوّلش منه ولا يوم، والسنة تبدأ total/0/total.
//   التاريخ يتقدّم سنة، وكل نوع ليه صف في «الحركة» بسبب «تجديد تلقائي».
// لو النوع اتغيّر اسمه، ده المكان الوحيد اللي يتعدّل.
var CARRY_TYPE = 'اعتيادى';
// المحرك شغّال. الحارس اليومي بيتخزن في خاصية المشروع دي.
var RENEW_LAST_KEY = 'renew:last';
var RENEW_NOTE_KEY = 'renewnote:';
var AUTO_RENEW_ENABLED = true;

function normType(name) {
  return String(name == null ? '' : name)
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, '').trim();
}

function carriesType(name) {
  return normType(name) === normType(CARRY_TYPE);
}

// العمالة الدائمة مش بتاخد تنبيهات تجديد. نوع التعاقد الفاضي = متعاقد.
function isPermanentContract(emp) {
  return normType(emp && emp.contractType) === normType('عمالة دائمة');
}

function renewalNext(current) {
  var cur = (current instanceof Date) ? current : new Date(current);
  if (!cur || isNaN(cur.getTime())) cur = new Date();
  return new Date(cur.getFullYear() + 1, cur.getMonth(), cur.getDate());
}

// بيدوّر على الصفوف اللي تاريخ تجديدها جاء، ويجدّدها. بيرجع ملخص للعرض والسجل.
function autoRenewPass() {
  var book = readSheet();
  var due = 0, renewed = 0, blocked = 0, soon = [];
  var out = [];
  for (var r = 1; r < book.values.length; r++) {
    var row = book.values[r];
    var emp = buildEmployee(row, book.cols, book.header);
    if (!emp || !emp.renewalDate) continue;
    var left = daysUntil(row[book.cols.renewal]);
    if (left === null) continue;
    if (left === 1 && !isPermanentContract(emp)) soon.push(emp.name);
    if (left > 0) continue;
    due++;
    var lock = LockService.getScriptLock();
    try { lock.waitLock(20000); } catch (e) { continue; }
    try {
      var id = digitsOnly(row[book.cols.id]);
      var name = cellText(row[book.cols.name]);
      var nextDate = renewalNext(row[book.cols.renewal]);
      var stamp = dateOnly(nextDate);
      // حارس التكرار: لو الحركة بتاعت النهارده اتكتبت قبل كده، الصف ده اتعمل خلاص
      if (moveExists('auto:' + id + ':' + stamp + ':0')) continue;
      var carryTotal = 0;
      var addList = [], remList = [], prevOldVal = 0;
      for (var t = 0; t < MAX_TYPES; t++) {
        var col = TYPES_START_COL - 1 + t;
        if (row[col] instanceof Date) continue;
        var raw = cellText(row[col]);
        if (!raw) continue;
        var parts = raw.split('/');
        var total = Number(latinDigits(String(parts[0] == null ? '' : parts[0]).trim()));
        var remain = Number(latinDigits(String(parts[2] == null ? '' : parts[2]).trim()));
        if (isNaN(total) || isNaN(remain)) continue;
        var carry = carriesType(cellText(book.header[col])) ? remain : 0;
        if (carry) carryTotal += carry;
        // الخلية الجديدة: المستحق كامل، مستهلك صفر، والمتبقي = المستحق
        var cell = total + '/0/' + total;
        addList.push({ t: displayType(cellText(book.header[col])), v: total });
        remList.push({ t: displayType(cellText(book.header[col])), v: total });
        book.sheet.getRange(r + 1, col + 1).setValue("'" + cell);
        try {
          appendMove({ name: 'النظام' }, id, name, cellText(book.header[col]), String(carry), '0',
            'تجديد تلقائي', 'auto:' + id + ':' + stamp + ':' + t, monthKey(nextDate),
            carry ? ('مُرحّل ' + carry + ' من ' + remain) : ('السنة الجديدة: ' + total + '، مافيش ترحيل'));
        } catch (e) {}
      }
      // رصيد سابق = اللي كان + المُرحّل (مش استبدال)
      if (carryTotal) {
        var prevOld = Number(latinDigits(cellText(row[book.cols.previous])));
        if (isNaN(prevOld)) prevOld = 0;
        prevOldVal = prevOld;
        book.sheet.getRange(r + 1, book.cols.previous + 1).setValue(String(prevOld + carryTotal));
      }
      book.sheet.getRange(r + 1, book.cols.renewal + 1).setValue(nextDate);
      // إشعار التجديد اللي الموظف بيشوفه أول ما يفتح التطبيق بعد التجديد.
      // بيتكتب مرة واحدة مع التجديد، وبيتمسح أول عرض ليه.
      try {
        var noteObj = { name: name, date: dateOnly(row[book.cols.renewal]), add: addList, rem: remList };
        // العمالة الدائمة بتاخد تهنئة السنة الجديدة بدل رسالة تجديد العقد. حدث واحد، رسالة واحدة.
        noteObj.kind = isPermanentContract(emp) ? 'greet' : 'renew';
        if (carryTotal) { noteObj.oldCarry = prevOldVal; noteObj.newCarry = prevOldVal + carryTotal; }
        // الحقول القديمة: تفضل موجودة لو نسخة قديمة من الواجهة لسه شغالة
        noteObj.added = addList.length ? addList[0].v : 0;
        noteObj.balance = remList.length ? remList[0].v : 0;
        props().setProperty(RENEW_NOTE_KEY + id, JSON.stringify(noteObj));
      } catch (e) {}
      // تنبيه واحد على الموبايل: التجديد كله بيتحسب تغيير واحد، مش تغيير لكل نوع.
      // من غير أرقام: الأرقام جوه التطبيق بس.
      try {
        var greeting = isPermanentContract(emp) ? ('كل سنة وانت طيب يا ' + name) : ('مبروك يا ' + name + ' تجديد العقد');
        empPushSend(id, greeting, 'افتح التطبيق لمعرفة رصيدك الجديد.');
      } catch (e) {}
      logAction({ name: 'النظام' }, 'تجديد تلقائي', name + ' (' + id + ')', 'التجديد الجديد: ' + stamp);
      renewed++;
      out.push({ id: id, name: name, date: stamp });
    } finally {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
  if (soon.length) { try { pushSend('تجديد بكرة', 'تجديد تلقائي بكرة: ' + soon.join('، ')); } catch (e) {} }
  return { due: due, renewed: renewed, soon: soon, items: out };
}

// مرة واحدة في اليوم: أي طلب بيمر من هنا، والحارس بيمنع التكرار
function maybeAutoRenew() {
  if (!AUTO_RENEW_ENABLED) return;
  ensureReminderTrigger();
  try {
    var today = dateOnly(new Date());
    var last = '';
    try { last = props().getProperty(RENEW_LAST_KEY) || ''; } catch (e) { return; }
    if (last === today) return;
    props().setProperty(RENEW_LAST_KEY, today);
    autoRenewPass();
  } catch (e) {}
}

function autoRenewInfo() {
  var last = '';
  try { last = props().getProperty(RENEW_LAST_KEY) || ''; } catch (e) {}
  return { enabled: AUTO_RENEW_ENABLED, carryType: CARRY_TYPE, lastRun: last };
}








// ================= مؤقت للاختبار فقط =================
function TEST_setNote() {
  props().setProperty(RENEW_NOTE_KEY + '99005', JSON.stringify({ name: 'اختبار إشعار', date: '2026-12-16', added: 12, balance: 21 }));
  Logger.log('NOTESET');
  return 'ok';
}
function TEST_cleanupRenewal() {
  var book = readSheet();
  var sheet = book.sheet;
  for (var r = book.values.length - 1; r >= 1; r--) if (digitsOnly(book.values[r][0]) === '99005') sheet.deleteRow(r + 1);
  var mv = movesSheet();
  var last = mv.getLastRow();
  if (last > 1) {
    var vals = mv.getRange(2, 1, last - 1, MOVES_HEADER.length).getValues();
    for (var i = vals.length - 1; i >= 0; i--) if (digitsOnly(vals[i][2]) === '99005') mv.deleteRow(i + 2);
  }
  var lg = ensureSheet(LOG_SHEET, LOG_HEADER);
  var ll = lg.getLastRow();
  if (ll > 1) {
    var lv = lg.getRange(2, 1, ll - 1, LOG_HEADER.length).getValues();
    for (var j = lv.length - 1; j >= 0; j--) if (cellText(lv[j][3]).indexOf('99005') >= 0) lg.deleteRow(j + 2);
  }
  var p = props();
  p.deleteProperty(RENEW_NOTE_KEY + '99005');
  p.deleteProperty('seen:99005');
  Logger.log('CLEANED');
  return 'ok';
}
// ================= نهاية الكود المؤقت =================

// ----------------------------- تهيئة أعمدة الإجازات
// E:I نص صريح (فمافيش 21/5/16 يتحوّل تاريخ)، وحماية بتحذير مش بمنع:
// السكربت بيقدر يكتب، والإنسان بياخد تحذير قبل ما يعدّل بيده.
function adminSetup(who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var book = readSheet();
  var sheet = book.sheet;
  var last = Math.max(sheet.getLastRow(), 2);
  var firstCol = TYPES_START_COL;
  var lastCol = TYPES_START_COL + MAX_TYPES - 1;
  var range = sheet.getRange(2, firstCol, last - 1, lastCol - firstCol + 1);
  range.setNumberFormat('@');
  var prot = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  for (var i = 0; i < prot.length; i++) {
    if (prot[i].getDescription() === SETUP_PROTECTION) { try { prot[i].remove(); } catch (e) {} }
  }
  range.protect().setDescription(SETUP_PROTECTION).setWarningOnly(true);
  logAction(who, 'تهيئة أعمدة الإجازات', 'E:I', 'نص صريح + تحذير عند التعديل اليدوي');
  return jsonResponse({ status: 'ok', rows: last - 1, columns: 'E:I', protected: SETUP_PROTECTION });
}

// ----------------------------- استرجاع وصول المسؤول
// لو تبويب Admins اتخرب أو اتمسح: افتح محرّر Apps Script، عدّل الاسم والكود تحت،
// اختار الدالة دي من قائمة الدوال، واضغط تشغيل مرة واحدة. بيكتب صف أساسي جديد.
function seedPrimaryAdmin() {
  var name = 'PUT THE ADMIN NAME HERE';
  var code = 'PUT THE NEW CODE HERE';
  if (name.indexOf('PUT ') === 0 || code.indexOf('PUT ') === 0) {
    throw new Error('عدّل الاسم والكود جوه الدالة الأول');
  }
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (cellText(values[r][0]) === name) {
      sheet.getRange(r + 1, 2).setValue(storeCode(code));
      sheet.getRange(r + 1, 3).setValue(true);
      sheet.getRange(r + 1, 4).setValue(true);
      return 'updated ' + name;
    }
  }
  sheet.appendRow([name, storeCode(code), true, true, new Date()]);
  return 'created ' + name;
}

// ----------------------------- المسؤولون

function isActive(value) {
  var t = String(value == null ? '' : value).trim().toUpperCase();
  return value === true || t === 'TRUE' || t === 'نعم' || t === '1';
}

function ensureSheet(name, header) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// أول مرة: نُنشئ ورقة المسؤولين ونضع فيها صف صاحب النظام، بكود مخزّن مثل كود الموظفين
function adminsSheet() {
  // لا كود افتراضي في الكود المصدري: أول مسؤول يُضاف من لوحة الإدارة فقط.
  return ensureSheet(ADMINS_SHEET, ADMINS_HEADER);
}

// يعرف مين المسؤول اللي بيدخل من الكود نفسه: كل مسؤول له كود خاص، ولا يُسمح بتكراره
var ADMIN_FAIL_LIMIT = 8;
var ADMIN_FAIL_WINDOW_MS = 10 * 60 * 1000;
var ADMIN_LOCK_MS = 5 * 60 * 1000;

function adminLocked() {
  try {
    var p = PropertiesService.getScriptProperties();
    var at = Number(p.getProperty('alock') || 0);
    if (!at) return false;
    if (Date.now() - at < ADMIN_LOCK_MS) return true;
    p.deleteProperty('alock');
    p.deleteProperty('afail');
    p.deleteProperty('afail_at');
    return false;
  } catch (e) { return false; }
}

function clearAdminFailures() {
  try {
    var p = PropertiesService.getScriptProperties();
    p.deleteProperty('afail');
    p.deleteProperty('afail_at');
  } catch (e) {}
}

function registerAdminFailure() {
  var n = 0;
  try {
    var p = PropertiesService.getScriptProperties();
    var start = Number(p.getProperty('afail_at') || 0);
    if (!start || Date.now() - start > ADMIN_FAIL_WINDOW_MS) {
      start = Date.now();
      p.setProperty('afail_at', String(start));
      p.setProperty('afail', '0');
    }
    n = Number(p.getProperty('afail') || 0) + 1;
    p.setProperty('afail', String(n));
    if (n >= ADMIN_FAIL_LIMIT) {
      p.setProperty('alock', String(Date.now()));
      p.deleteProperty('afail');
      p.deleteProperty('afail_at');
    }
    // محاولة واحدة كل ٥ دقايق في السجل، مش صف لكل محاولة
    var last = Number(p.getProperty('afail_log') || 0);
    if (Date.now() - last > 5 * 60 * 1000) {
      p.setProperty('afail_log', String(Date.now()));
      logAction({ name: 'النظام' }, n >= ADMIN_FAIL_LIMIT ? 'قفل دخول المسؤول' : 'كود مسؤول غلط', '', 'المحاولة ' + n);
    }
  } catch (e) {}
  return n;
}

function adminAuth(code) {
  var raw = String(code == null ? '' : code).trim();
  if (!raw) return null;
  if (adminLocked()) return null;
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!isActive(row[2])) continue;
    if (codeMatches(cellText(row[1]), raw)) {
      clearAdminFailures();
      return { name: cellText(row[0]), primary: isActive(row[3]), rowIndex: r };
    }
  }
  registerAdminFailure();
  return null;
}

function adminCodeTaken(code, exceptRow) {
  var raw = String(code == null ? '' : code).trim();
  if (!raw) return false;
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (r === exceptRow) continue;
    if (!isActive(values[r][2])) continue;
    if (codeMatches(cellText(values[r][1]), raw)) return true;
  }
  return false;
}

function logAction(who, action, target, details) {
  bumpRev();
  var sheet = ensureSheet(LOG_SHEET, LOG_HEADER);
  sheet.appendRow([stampCell(), who ? who.name : '', action, target || '', details || '']);
}

// نشاط اليوم: مين دخل، كام مرة، والساعة كام، ومين ما دخلش
function adminActivity(who) {
  var today = stampNow().slice(0, 10);
  var sheet = ensureSheet(SIGNIN_SHEET, SIGNIN_HEADER);
  var values = sheet.getDataRange().getValues();
  var byId = {};
  var order = [];
  for (var r = 1; r < values.length; r++) {
    var at = stampText(values[r][0]);
    if (at.indexOf(today) !== 0) continue;
    var id = digitsOnly(values[r][1]);
    if (!id) continue;
    if (!byId[id]) { byId[id] = { id: id, name: cellText(values[r][2]), count: 0, times: [] }; order.push(id); }
    byId[id].count++;
    byId[id].times.push(at.slice(11));
  }
  var book = readSheet();
  var absent = [];
  for (var i = 1; i < book.values.length; i++) {
    var emp = buildEmployee(book.values[i], book.cols, book.header);
    if (!emp) continue;
    if (!byId[emp.id]) absent.push({ id: emp.id, name: emp.name });
  }
  var present = [];
  for (var k = 0; k < order.length; k++) present.push(byId[order[k]]);
  return jsonResponse({ status: 'ok', date: today, present: present, absent: absent });
}

function adminLog(who) {
  var sheet = ensureSheet(LOG_SHEET, LOG_HEADER);
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var r = Math.max(1, values.length - 25); r < values.length; r++) {
    out.push({
      at: stampText(values[r][0]),
      who: cellText(values[r][1]),
      action: cellText(values[r][2]),
      target: cellText(values[r][3]),
      details: cellText(values[r][4])
    });
  }
  return jsonResponse({ status: 'ok', entries: out.reverse() });
}

function adminAdmins(who) {
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < values.length; r++) {
    out.push({
      name: cellText(values[r][0]),
      active: isActive(values[r][2]),
      primary: isActive(values[r][3]),
      added: cellText(values[r][4])
    });
  }
  return jsonResponse({ status: 'ok', admins: out, me: { name: who.name, primary: who.primary } });
}

function adminAdd(req, who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var name = String(req.name == null ? '' : req.name).trim();
  var code = String(req.code == null ? '' : req.code).trim();
  if (!name) return jsonResponse({ status: 'name_required' });
  if (code.length < MIN_CODE_LENGTH) return jsonResponse({ status: 'weak_password' });
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (cellText(values[r][0]) === name) return jsonResponse({ status: 'name_taken' });
  }
  if (adminCodeTaken(code, -1)) return jsonResponse({ status: 'code_taken' });
  sheet.appendRow([name, storeCode(code), true, false, new Date()]);
  logAction(who, 'إضافة مسؤول', name, '');
  return jsonResponse({ status: 'ok' });
}

function adminSetCode(req, who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var name = String(req.name == null ? '' : req.name).trim();
  var code = String(req.code == null ? '' : req.code).trim();
  if (code.length < MIN_ADMIN_CODE_LENGTH) return jsonResponse({ status: 'weak_admin_code' });
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (cellText(values[r][0]) !== name) continue;
    if (adminCodeTaken(code, r)) return jsonResponse({ status: 'code_taken' });
    sheet.getRange(r + 1, 2).setValue(storeCode(code));
    logAction(who, 'تغيير كود مسؤول', name, '');
    return jsonResponse({ status: 'ok' });
  }
  return jsonResponse({ status: 'not_found' });
}

function adminDisable(req, who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var name = String(req.name == null ? '' : req.name).trim();
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (cellText(values[r][0]) !== name) continue;
    if (isActive(values[r][3])) return jsonResponse({ status: 'primary_locked' });
    var next = req.disabled === true;
    sheet.getRange(r + 1, 3).setValue(!next);
    logAction(who, next ? 'إيقاف مسؤول' : 'تفعيل مسؤول', name, '');
    return jsonResponse({ status: 'ok' });
  }
  return jsonResponse({ status: 'not_found' });
}

function adminRemove(req, who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var name = String(req.name == null ? '' : req.name).trim();
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (cellText(values[r][0]) !== name) continue;
    if (isActive(values[r][3])) return jsonResponse({ status: 'primary_locked' });
    sheet.deleteRow(r + 1);
    logAction(who, 'حذف مسؤول', name, '');
    return jsonResponse({ status: 'ok' });
  }
  return jsonResponse({ status: 'not_found' });
}

// الحذف من اللوحة ينقل الصف إلى الأرشيف بكل أرقامه، ولا يمسح شيئاً
function adminArchive(req, who) {
  if (!who.primary) return jsonResponse({ status: 'not_allowed' });
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var id = digitsOnly(row.values[row.cols.id]);
  var want = book.header.concat(['تاريخ الحذف', 'بواسطة']);
  var archive = ensureSheet(ARCHIVE_SHEET, want);
  // الورقة موجودة من قبل بعناوين أقل: نكمّل صف العناوين ليطابق اللي بنكتبه
  var head = archive.getRange(1, 1, 1, want.length).getValues()[0];
  for (var h = 0; h < want.length; h++) {
    if (cellText(head[h]) !== cellText(want[h])) archive.getRange(1, h + 1).setValue(want[h]);
  }
  archive.appendRow(row.values.concat([new Date(), who.name]));
  book.sheet.deleteRow(row.index + 1);
  clearLock(id);
  props().deleteProperty(seenKey(id));
  logAction(who, 'حذف موظف', cellText(row.values[row.cols.name]) + ' (' + id + ')', 'نُقل إلى الأرشيف');
  return jsonResponse({ status: 'ok' });
}

// تعديل أيام إجازة: النوع بالترتيب من اليسار (0 = الأول)، والوضع إما فرق أو رقم صريح
function adminAdjust(req, who) {
  // القفل يغطي القراءة والحساب والكتابة كلها: مسؤولان في نفس اللحظة لا يدهس أحدهما الآخر
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { return jsonResponse({ status: 'busy' }); }
  try {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var index = Number(req.typeIndex);
  if (isNaN(index) || index < 0 || index >= MAX_TYPES) return jsonResponse({ status: 'bad_type' });
  var col = TYPES_START_COL - 1 + index;
  if (row.values[col] instanceof Date) return jsonResponse({ status: 'bad_cell' });
  var raw = cellText(row.values[col]);
  if (!raw) return jsonResponse({ status: 'empty_type' });
  var ref = req.reqId ? 'adj:' + String(req.reqId).slice(0, 60) : '';
  if (ref && moveExists(ref)) return jsonResponse({ status: 'ok', duplicate: true, cell: raw });
  var parts = raw.split('/');
  var total = Number(latinDigits(String(parts[0] == null ? '' : parts[0]).trim()));
  var remaining = Number(latinDigits(String(parts[2] == null ? '' : parts[2]).trim()));
  if (isNaN(total) || isNaN(remaining)) return jsonResponse({ status: 'bad_cell' });
  var beforeUsed = total - remaining;
  var amount = Number(latinDigits(String(req.days == null ? '' : req.days).trim()));
  if (isNaN(amount)) return jsonResponse({ status: 'bad_days' });
  var nextTotal = total;
  var nextRemaining;
  if (req.mode === 'set') {
    nextRemaining = amount;
  } else if (req.mode === 'add') {
    // منح أيام: يزيد المستحق والمتبقي معاً، فلا يصبح المستهلك سالباً
    nextTotal = total + amount;
    nextRemaining = remaining + amount;
  } else {
    nextRemaining = remaining + amount;
  }
  if (nextRemaining < 0) return jsonResponse({ status: 'negative' });
  if (nextTotal < 0) return jsonResponse({ status: 'negative' });
  var nextUsed = nextTotal - nextRemaining;
  if (nextUsed < 0) return jsonResponse({ status: 'negative' });
  var cell = nextTotal + '/' + nextUsed + '/' + nextRemaining;
  // الشرطة العليا تجعل الخلية نصاً، وإلا قرأها الجدول تاريخاً مثل 2013/02/11
  book.sheet.getRange(row.index + 1, col + 1).setValue("'" + cell);
  try {
    appendMove(who, digitsOnly(row.values[row.cols.id]), cellText(row.values[row.cols.name]), cellText(book.header[col]),
      String(nextRemaining - remaining),
      req.mode === 'add' ? '0' : String(nextUsed - beforeUsed),
      req.mode === 'set' ? 'ضبط الرصيد' : (req.mode === 'add' ? 'منح أيام' : 'خصم أيام'),
      ref, monthKey(new Date()));
  } catch (err) {}
  logAction(who, req.mode === 'set' ? 'ضبط الرصيد' : 'إضافة أيام', cellText(row.values[row.cols.name]) + ' (' + digitsOnly(row.values[row.cols.id]) + ')', cellText(book.header[col]) + ': ' + raw + ' ← ' + cell);
  // تغيير واحد = تنبيه واحد. إعادة المحاولة بنفس reqId بتخرج من فوق قبل الكتابة، فمافيش تنبيه تاني.
  notifyBalanceChanged(row.values[row.cols.id]);
  return jsonResponse({ status: 'ok', cell: cell, before: raw });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function adminList() {
  var book = readSheet();
  var out = [];
  for (var r = 1; r < book.values.length; r++) {
    var emp = buildEmployee(book.values[r], book.cols, book.header);
    if (emp) {
      emp.locked = isLocked(emp.id);
      out.push(emp);
    }
  }
  return jsonResponse({ status: 'ok', employees: out, autoRenew: autoRenewInfo() });
}

/* تصحيح موبايل موظف بعد ما اتسجّل غلط في أول دخول. نفس حرص تصفير الكود: بيكتب في الشيت وبيتسجل في السجل. */
function adminSetMobile(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var raw = String(req.newMobile == null ? '' : req.newMobile);
  var next = normalizeMobile(raw);
  if (digitsOnly(raw) && !next) return jsonResponse({ status: 'bad_mobile' });
  if (next) {
    var owner = mobileOwnerId(book, row.index, next);
    if (owner) return jsonResponse({ status: 'mobile_taken' });
  }
  book.sheet.getRange(row.index + 1, row.cols.mobile + 1).setValue(next ? ("'" + next) : '');
  logAction(who, next ? 'تصحيح موبايل' : 'مسح موبايل', cellText(row.values[row.cols.name]), next || '');
  return jsonResponse({ status: 'ok', mobile: next });
}

function adminSetPassword(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var next = String(req.newPassword == null ? '' : req.newPassword).trim();
  if (next && next.length < MIN_CODE_LENGTH) return jsonResponse({ status: 'weak_password' });
  book.sheet.getRange(row.index + 1, row.cols.pass + 1).setValue(next ? storeCode(next) : '');
  clearLock(digitsOnly(row.values[row.cols.id]));
  logAction(who, next ? 'تعيين كود' : 'تصفير كود', cellText(row.values[row.cols.name]), '');
  return jsonResponse({ status: 'ok' });
}

function adminUnlock(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  clearLock(digitsOnly(row.values[row.cols.id]));
  logAction(who, 'فتح حساب مقفول', cellText(row.values[row.cols.name]), '');
  return jsonResponse({ status: 'ok' });
}

function adminBlock(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  book.sheet.getRange(row.index + 1, row.cols.blocked + 1).setValue(!!req.blocked);
  logAction(who, req.blocked ? 'حظر' : 'فك حظر', cellText(row.values[row.cols.name]), '');
  return jsonResponse({ status: 'ok' });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

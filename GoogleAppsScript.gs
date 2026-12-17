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

// ----------------------------- الجلسات
// الكاش (CacheService) ممكن يفرغ قبل وقته، والجلسة اللي تموت قبل ميعادها بتطرد
// الموظف وهو في نص الشغل. فالنسخة الأصلية بتتكتب في خصائص المشروع، والكاش
// بيبقى الطريق السريع بس: نقرا من الكاش، ولو فاضي نقرا من الخصائص.
var SESS_HOURS = 6;
var SESS_PREFIX = 'sess:';
var ADM_SESS_PREFIX = 'asess:';

function sessAlive(at) {
  var t = Number(at || 0);
  return !!t && (Date.now() - t) < SESS_HOURS * 3600000;
}

// مرة واحدة عند كل دخول: نشيل سجلات الجلسات اللي عدّت مدتها
function sweepSessions() {
  try {
    var all = props().getProperties() || {};
    for (var k in all) {
      if (k.indexOf(SESS_PREFIX) !== 0 && k.indexOf(ADM_SESS_PREFIX) !== 0) continue;
      var at = 0;
      try { at = Number(JSON.parse(all[k]).at || 0); } catch (err) { at = 0; }
      if (!sessAlive(at)) { try { props().deleteProperty(k); } catch (err) {} }
    }
  } catch (err) {}
}

function issueToken(id, emp) {
  var token = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  var rec = JSON.stringify({ id: digitsOnly(id), name: (emp && emp.name) ? emp.name : '', at: Date.now() });
  try { CacheService.getScriptCache().put('t:' + token, rec, SESS_HOURS * 3600); } catch (err) {}
  try { props().setProperty(SESS_PREFIX + token, rec); } catch (err) {}
  sweepSessions();
  return token;
}

function resumeByToken(token) {
  if (!token) return null;
  var key = 't:' + String(token);
  var raw = '';
  try { raw = CacheService.getScriptCache().get(key) || ''; } catch (err) { raw = ''; }
  if (!raw) {
    // الكاش فاضي: نقرا النسخة الدائمة ونرجّع ندفّي الكاش
    try { raw = props().getProperty(SESS_PREFIX + String(token)) || ''; } catch (err) { raw = ''; }
    if (raw) { try { CacheService.getScriptCache().put(key, raw, SESS_HOURS * 3600); } catch (err) {} }
  }
  if (!raw) return null;
  var rec = null;
  try { rec = JSON.parse(raw); } catch (err) { rec = null; }
  if (!rec || !rec.id) return null;
  if (!rec.at) {
    // سجل من النسخة القديمة (كاش بس): نعتبره لسه صالح ونحوّله للشكل الجديد
    rec = { id: rec.id, name: (rec.emp && rec.emp.name) ? rec.emp.name : '', at: Date.now() };
    try { props().setProperty(SESS_PREFIX + String(token), JSON.stringify(rec)); } catch (err) {}
  }
  if (!sessAlive(rec.at)) {
    try { props().deleteProperty(SESS_PREFIX + String(token)); } catch (err) {}
    try { CacheService.getScriptCache().remove(key); } catch (err) {}
    return null;
  }
  return { id: rec.id, emp: { id: rec.id, name: rec.name || '' } };
}

// رفض من غير أثر: نسجّل الطلب نفسه (اسم العملية ووجود الكود أو التوكن) مش قيمته
function logAdminRefusal(action, req) {
  try {
    var p = PropertiesService.getScriptProperties();
    var last = Number(p.getProperty('aref_log') || 0);
    if (Date.now() - last < 30000) return;
    p.setProperty('aref_log', String(Date.now()));
    var code = String(req && req.adminCode == null ? '' : req.adminCode).trim();
    var tok = req && req.adminToken ? 'موجود' : 'مفقود';
    logAction({ name: 'النظام' }, 'طلب مسؤول مرفوض', String(action || ''), 'كود=' + (code ? 'موجود' : 'مفقود') + ' · توكن=' + tok + (code ? ' · ' + codeShape(code) : ''));
  } catch (e) {}
}
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(req.action || 'login');
    // العدّاد العام مش بيحاسب أوامر المسؤول: ضغطة زر منه ما ينفعش تترد بـ busy
    // بسبب حركة تانية على نفس السكربت. أوامر المسؤول محمية بالكود والقفل.
    if (action.indexOf('admin_') !== 0 && overRate()) return jsonResponse({ status: 'busy' });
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
    if (action === 'admin_wa_begin') return adminWaBegin(req);
    if (action === 'admin_wa_finish') return adminWaFinish(req);
    if (action === 'wa_begin') return waBegin(req);
    if (action === 'wa_finish') return waFinish(req);
    if (action === 'wa_register_begin') return waRegisterBegin(req);
    if (action === 'wa_register_finish') return waRegisterFinish(req);
    if (action === 'resume') {
      var hit = resumeByToken(req.token);
      if (!hit) return jsonResponse({ status: 'expired' });
      // الجلسة بقت بتحمل المعرف والاسم بس، فالسجل الكامل يتقرا من الشيت
      var empR = null;
      try {
        var bookR = readSheet();
        var rowR = findRow(bookR, hit.id);
        if (rowR) empR = buildEmployee(rowR.values, rowR.cols, bookR.header);
      } catch (err) { empR = null; }
      return jsonResponse({ status: 'ok', employee: empR || hit.emp, changes: null, resumed: true });
    }
    if (action.indexOf('admin_') === 0) {
      var who = adminAuth(req.adminCode, req.adminToken);
      if (!who) {
        logAdminRefusal(action, req);
        return jsonResponse({ status: 'wrong_admin' });
      }
      if (action === 'admin_list') {
        try { logAction(who, 'دخول مسؤول', who.name, ''); } catch (err) {}
        return adminList();
      }
      if (action === 'admin_boot') {
        try { logAction(who, 'دخول مسؤول', who.name, ''); } catch (err) {}
        return adminBoot(who);
      }
      if (action === 'admin_set_password') return adminSetPassword(req, who);
      if (action === 'admin_set_mobile') return adminSetMobile(req, who);
      if (action === 'admin_clear_biometric') return adminClearBiometric(req, who);
      if (action === 'admin_wa_register_begin') return adminWaRegisterBegin(req, who);
      if (action === 'admin_wa_register_finish') return adminWaRegisterFinish(req, who);
      if (action === 'admin_wa_clear') return adminWaClear(req, who);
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
// الكود بيتخزن بحروف صغيرة: الموبايل بيحوّل أول حرف كابيتال، والكود اللي بيتقرا
// من شاشة ويتكتب على تليفون مش المفروض يقع عشان حرف كبير. القفل هو الحماية الحقيقية.
function normalizeCode(code) {
  var s = String(code == null ? '' : code).trim().toLowerCase();
  // أرقام عربية (٠-٩) وفارسية (۰-۹) بتتحوّل لأرقام إنجليزي: كيبورد الموبايل العربي
  // بيكتب ٠١٢٣، والكود المخزّن 0123، فالمقارنة كانت بتفشل من غير سبب
  s = s.replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
  s = s.replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  return s;
}
function storeCode(code) {
  var salt = makeSalt();
  return salt + ':' + hashCode(normalizeCode(code), salt);
}

function codeMatches(stored, code) {
  var parts = String(stored || '').split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  var raw = String(code == null ? '' : code).trim();
  if (raw === '') return false;
  if (hashCode(raw, parts[0]) === parts[1]) return true;
  var norm = normalizeCode(raw);
  if (norm !== raw && hashCode(norm, parts[0]) === parts[1]) return true;
  return false;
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

// ---------- تقويم الخلية: اليوم والشهر والسنة زي ما هما مكتوبين في الجدول
// الشيت ده getSpreadsheetTimeZone بيرجّع فيه فاضي، وساعتها Apps Script بيحوّل الـ Date بـ UTC،
// فأي Date بيتكتب في خلية بيظهر يوم قبل. الحساب هنا بالتقويم، مش باللحظة.
function sheetTz() {
  var tz = '';
  try { tz = String(spreadsheet().getSpreadsheetTimeZone() || ''); } catch (e) { tz = ''; }
  return tz || Session.getScriptTimeZone() || 'Africa/Cairo';
}

function ymdOf(value) {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    var p = Utilities.formatDate(value, sheetTz(), 'yyyy/M/d').split('/');
    return { y: Number(p[0]), m: Number(p[1]), d: Number(p[2]) };
  }
  var t = cellText(value);
  if (!t) return null;
  var m = t.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  var d = new Date(t);
  if (isNaN(d.getTime())) return null;
  var q = Utilities.formatDate(d, sheetTz(), 'yyyy/M/d').split('/');
  return { y: Number(q[0]), m: Number(q[1]), d: Number(q[2]) };
}

function ymdText(v) { return v ? v.y + '/' + v.m + '/' + v.d : ''; }
function ymdIso(v) { return v ? v.y + '-' + pad2(v.m) + '-' + pad2(v.d) : ''; }
function isLeapYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

// نفس اليوم من السنة الجاية، و29 فبراير في سنة مش كبيسة يبقى 28
function nextYearYmd(v) {
  if (!v) return null;
  var y = v.y + 1, m = v.m, d = v.d;
  if (m === 2 && d === 29 && !isLeapYear(y)) d = 28;
  return { y: y, m: m, d: d };
}

function dateOnly(value) {
  var v = ymdOf(value);
  return v ? ymdIso(v) : '';
}

function daysUntil(value) {
  var a = ymdOf(value), t = ymdOf(new Date());
  if (!a || !t) return null;
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(t.y, t.m - 1, t.d)) / 86400000);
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

// فتح الملف مرة واحدة في الطلب: كل SpreadsheetApp.openById نداء خدمة لوحده،
// وكان الطلب الواحد بيفتحه خمس وست مرات.
var _SS = null;
function spreadsheet() {
  if (!_SS) _SS = SpreadsheetApp.openById(SPREADSHEET_ID);
  return _SS;
}

function readSheet() {
  var sheet = spreadsheet().getSheetByName(SHEET_NAME);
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
    hasPassword: !!cellText(row[cols.pass]),
    hasBiometric: !!waGet(id)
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

/* تدفئة الصبح: مشغّل كل ١٠ دقايق بيلمس السكربت وخلاص، عشان أول موظف الصبح
   ما يدفعش تمن بدء التشغيل من الأول. بره الفترة ٦-١٠ بيرجع فورًا.
   التكلفة: حوالي ١٤٤ تشغيل في اليوم، أغلبها أقل من ثانية، يعني دقيقة أو دقيقتين
   من حصة التنفيذ اليومية (٩٠ دقيقة للحساب العادي). */
var WARM_FROM_HOUR = 6;
var WARM_TO_HOUR = 10;
function keepWarm() {
  try {
    var h = Number(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'H'));
    if (h < WARM_FROM_HOUR || h >= WARM_TO_HOUR) return;
  } catch (e) {}
  // لمسة خفيفة: خاصية واحدة، من غير شيت ولا شبكة
  try { props().getProperty('rev'); } catch (e) {}
}

function ensureWarmTrigger() {
  try {
    var tr = ScriptApp.getProjectTriggers();
    for (var i = 0; i < tr.length; i++) {
      if (tr[i].getHandlerFunction() === 'keepWarm') return false;
    }
    ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(10).create();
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

function monthPayload(month, emps) {
  if (!/^[0-9]{4}-[0-9]{2}$/.test(String(month || ''))) month = monthKey(new Date());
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
  var people = emps;
  if (!people) {
    people = [];
    var book = readSheet();
    for (var r2 = 1; r2 < book.values.length; r2++) {
      var emp = buildEmployee(book.values[r2], book.cols, book.header);
      if (emp) people.push({ id: emp.id, name: emp.name });
    }
  }
  for (var p2 = 0; p2 < people.length; p2++) {
    if (!map[people[p2].id]) { map[people[p2].id] = { id: people[p2].id, name: people[p2].name, types: [], taken: 0, recorded: 0, notes: [] }; order.push(people[p2].id); }
  }
  var list = [];
  for (var j = 0; j < order.length; j++) list.push(map[order[j]]);
  list.sort(function (a, b) { return (b.taken - a.taken) || String(a.name).localeCompare(String(b.name)); });
  var keys = [];
  for (var mk in months) if (months.hasOwnProperty(mk)) keys.push(mk);
  keys.sort();
  keys.reverse();
  if (keys.indexOf(month) < 0) keys.unshift(month);
  return { month: month, months: keys, employees: list };
}

function adminMonth(who, req) {
  return jsonResponse(monthPayload(String(req.month == null ? '' : req.month).trim(), null));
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

// تاريخ التجديد الجاي كتقويم، بيتقرا من الخلية نفسها (نص أو Date) من غير أي تحويل مناطق زمنية
function renewalAnchor(value) {
  var v = ymdOf(value);
  if (!v) v = ymdOf(new Date());
  return nextYearYmd(v);
}

function renewalNext(current) {
  var v = renewalAnchor(current);
  return new Date(v.y, v.m - 1, v.d);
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
      var nextYmd = renewalAnchor(row[book.cols.renewal]);
      var nextDate = new Date(nextYmd.y, nextYmd.m - 1, nextYmd.d);
      var stamp = ymdIso(nextYmd);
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
      // نص صريح زي باقي صفوف العمود: الـ Date هنا بيتحوّل بـ UTC فيظهر يوم قبل
      book.sheet.getRange(r + 1, book.cols.renewal + 1).setValue("'" + ymdText(nextYmd));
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
  ensureWarmTrigger();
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
  sheet.appendRow([name, storeCode(code), true, true, dateOnly(new Date())]);
  return 'created ' + name;
}

// ----------------------------- المسؤولون

function isActive(value) {
  var t = String(value == null ? '' : value).trim().toUpperCase();
  return value === true || t === 'TRUE' || t === 'نعم' || t === '1';
}

function ensureSheet(name, header) {
  var ss = spreadsheet();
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

// شكل الكود اللي وصل، مش الكود نفسه
function codeShape(v) {
  var s = String(v == null ? '' : v);
  var first = s.charAt(0);
  var upper = first >= 'A' && first <= 'Z';
  var nonAscii = /[^\x00-\x7F]/.test(s);
  var space = /\s/.test(s);
  var hidden = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00A0]/.test(s);
  return 'len=' + s.length + ' upper=' + (upper ? 'yes' : 'no') + ' nonascii=' + (nonAscii ? 'yes' : 'no') + ' space=' + (space ? 'yes' : 'no') + ' hidden=' + (hidden ? 'yes' : 'no');
}
function registerAdminFailure(submitted) {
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
      logAction({ name: 'النظام' }, n >= ADMIN_FAIL_LIMIT ? 'قفل دخول المسؤول' : 'كود مسؤول غلط', '', 'المحاولة ' + n + (submitted == null ? '' : ' · ' + codeShape(submitted)));
    }
  } catch (e) {}
  return n;
}

function adminAuth(code, token) {
  // توكن جلسة (من دخول بالبصمة) أو الكود نفسه: الاتنين بيمشّوا بنفس التحقق بعد كده
  var byToken = resumeAdminToken(token);
  if (byToken) return { name: byToken.name, primary: byToken.primary, viaToken: true };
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
  registerAdminFailure(code);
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
      added: cellText(values[r][4]),
      biometric: !!admWaGet(cellText(values[r][0]))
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
  sheet.appendRow([name, storeCode(code), true, false, dateOnly(new Date())]);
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
    if (next) admWaClear(name);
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
    admWaClear(name);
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
  // نص صريح مش Date: الشيت من غير منطقة زمنية وApps Script بيحوّل الـ Date بـ UTC
  archive.appendRow(row.values.concat([stampCell(), who.name]));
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

// كل اللي اللوحة محتاجاه في طلب واحد: الموظفين والأدمنة ونشاط اليوم وآخر السجل.
// قبل كده كان أربع طلبات، وكل طلب بيدفع تمن الطلب كامل (١.٤ ثانية قبل أي شغل).
function bootPayload(who) {
  var book = readSheet();
  var snap = {};
  try { snap = props().getProperties() || {}; } catch (e) { snap = {}; }
  var now = Date.now();
  var employees = [];
  for (var r = 1; r < book.values.length; r++) {
    var emp = buildEmployee(book.values[r], book.cols, book.header);
    if (!emp) continue;
    var lockRaw = snap[lockKey(emp.id)];
    var locked = false;
    if (lockRaw) {
      var at = Number(lockRaw);
      locked = !!at && !isNaN(at) && (now - at) < LOCK_MINUTES * 60000;
      if (!locked) { try { props().deleteProperty(lockKey(emp.id)); } catch (e) {} }
    }
    emp.locked = locked;
    emp.hasBiometric = !!snap[WA_PREFIX + emp.id];
    employees.push(emp);
  }
  var admins = [];
  var admValues = adminsSheet().getDataRange().getValues();
  for (var i = 1; i < admValues.length; i++) {
    var nm = cellText(admValues[i][0]);
    admins.push({
      name: nm,
      active: isActive(admValues[i][2]),
      primary: isActive(admValues[i][3]),
      added: cellText(admValues[i][4]),
      biometric: !!snap[ADM_WA_PREFIX + nm.trim()]
    });
  }
  return {
    status: 'ok',
    employees: employees,
    admins: admins,
    me: { name: who.name, primary: !!who.primary },
    activity: activityTail(employees),
    log: logTail(),
    autoRenew: autoRenewInfo(),
    month: monthPayload(monthKey(new Date()), employees)
  };
}

function adminBoot(who) {
  return jsonResponse(bootPayload(who));
}

// نشاط اليوم من آخر ٤٠٠ صف بس، مش من الشيت كله (فيه ~١٧٠ صف منسق وفاضي)
function activityTail(employees) {
  var today = stampNow().slice(0, 10);
  var sheet = ensureSheet(SIGNIN_SHEET, SIGNIN_HEADER);
  var last = sheet.getLastRow();
  var take = Math.min(last, 400);
  var values = take > 1 ? sheet.getRange(last - take + 1, 1, take, 3).getValues() : [];
  var byId = {};
  var order = [];
  for (var r = 0; r < values.length; r++) {
    var at = stampText(values[r][0]);
    if (at.indexOf(today) !== 0) continue;
    var id = digitsOnly(values[r][1]);
    if (!id) continue;
    if (!byId[id]) { byId[id] = { id: id, name: cellText(values[r][2]), count: 0, times: [] }; order.push(id); }
    byId[id].count++;
    byId[id].times.push(at.slice(11));
  }
  var absent = [];
  for (var i = 0; i < employees.length; i++) {
    if (!byId[employees[i].id]) absent.push({ id: employees[i].id, name: employees[i].name });
  }
  var present = [];
  for (var k = 0; k < order.length; k++) present.push(byId[order[k]]);
  return { date: today, present: present, absent: absent };
}

// آخر ٢٥ سطر من السجل بس
function logTail() {
  var sheet = ensureSheet(LOG_SHEET, LOG_HEADER);
  var last = sheet.getLastRow();
  var take = Math.min(last, 25);
  if (take < 1) return [];
  var values = sheet.getRange(last - take + 1, 1, take, 5).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    out.push({
      at: stampText(values[r][0]),
      who: cellText(values[r][1]),
      action: cellText(values[r][2]),
      target: cellText(values[r][3]),
      details: cellText(values[r][4])
    });
  }
  return out.reverse();
}

function adminList() {
  var book = readSheet();
  var out = [];
  for (var r = 1; r < book.values.length; r++) {
    var emp = buildEmployee(book.values[r], book.cols, book.header);
    if (emp) {
      emp.locked = isLocked(emp.id);
      emp.hasBiometric = waHas(emp.id);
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

// ================= بصمة الموبايل (WebAuthn) =================
// الاعتماد بيتخزن على رقم البصمة في خصائص المشروع، مش في الشيت.
// السيرفر بيحتفظ بالمفتاح العام بس؛ المفتاح الخاص مايسيبش الموبايل أبداً.
var WA_PREFIX = 'wa:';
var WA_RP_ID = 'abwmatthew.github.io';
var WA_ORIGIN = 'https://abwmatthew.github.io';
var WA_CHALLENGE_PREFIX = 'wach:';
var WA_CHALLENGE_MINUTES = 5;

function waGet(id) {
  try {
    var raw = props().getProperty(WA_PREFIX + digitsOnly(id));
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function waSave(id, obj) {
  props().setProperty(WA_PREFIX + digitsOnly(id), JSON.stringify(obj));
}

function waClear(id) {
  try { props().deleteProperty(WA_PREFIX + digitsOnly(id)); return true; } catch (e) { return false; }
}

function waHas(id) { return !!waGet(id); }

// كل اعتمادات الموظفين في قراءة واحدة: قايمة للموبايل، وخريطة من معرّف الاعتماد لصاحبه.
// زي ما المسؤول بيعمل: الاعتماد نفسه هو اللي يقول مين صاحبه، مش الرقم اللي بيتكتب.
function waAll() {
  var list = [];
  var byCred = {};
  try {
    var all = props().getProperties();
    for (var k in all) {
      if (k.indexOf(WA_PREFIX) !== 0) continue;
      var id = k.slice(WA_PREFIX.length);
      if (!/^[0-9]+$/.test(id)) continue;
      var cred = null;
      try { cred = JSON.parse(all[k]); } catch (e) { cred = null; }
      if (!cred || !cred.credId || !cred.pubKey) continue;
      list.push({ id: id, cred: cred });
      byCred[cred.credId] = id;
    }
  } catch (e) {}
  return { list: list, byCred: byCred };
}

function bytesToHex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function b64uToBytes(s) {
  var b = String(s == null ? '' : s).replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  var raw = Utilities.base64Decode(b);
  var out = [];
  for (var i = 0; i < raw.length; i++) out.push((raw[i] + 256) % 256);
  return out;
}

function bytesToB64u(bytes) {
  // لازم مصفوفة بايتات: لو دخلنا نص، الأكواد فوق ١٢٧ بتتحول '?' وده بيفسد معرّف الاعتماد
  var arr = [];
  for (var i = 0; i < bytes.length; i++) arr.push((bytes[i] + 256) % 256);
  return String(Utilities.base64EncodeWebSafe(arr)).replace(/=+$/, '');
}

// فك ترميز CBOR صغير: بيكفي إننا نوصل لخريطة الـ attestation ونجيب authData.
function cborRead(bytes, pos, depth) {
  if (depth > 8) return null;
  var b = bytes[pos];
  if (b == null) return null;
  var major = b >> 5;
  var info = b & 31;
  var p = pos + 1;
  var len = info;
  if (info === 24) { len = bytes[p]; p += 1; }
  else if (info === 25) { len = (bytes[p] << 8) | bytes[p + 1]; p += 2; }
  else if (info === 26) { len = ((bytes[p] << 24) >>> 0) + (bytes[p + 1] << 16) + (bytes[p + 2] << 8) + bytes[p + 3]; p += 4; }
  else if (info === 27) { var hi = ((bytes[p] << 24) >>> 0) + (bytes[p + 1] << 16) + (bytes[p + 2] << 8) + bytes[p + 3]; var lo = ((bytes[p + 4] << 24) >>> 0) + (bytes[p + 5] << 16) + (bytes[p + 6] << 8) + bytes[p + 7]; len = hi * 4294967296 + lo; p += 8; }
  if (major === 0) return { v: len, next: p };
  if (major === 1) return { v: -1 - len, next: p };
  if (major === 2) return { v: bytes.slice(p, p + len), next: p + len, bytes: true };
  if (major === 3) { var t = ''; for (var ti = 0; ti < len; ti++) t += String.fromCharCode((bytes[p + ti] + 256) % 256); return { v: t, next: p + len, text: true }; }
  if (major === 4) {
    var arr = [], q = p;
    for (var i = 0; i < len; i++) { var item = cborRead(bytes, q, depth + 1); if (!item) return null; arr.push(item); q = item.next; }
    return { v: arr, next: q };
  }
  if (major === 5) {
    var map = {}, q2 = p;
    for (var j = 0; j < len; j++) {
      var k = cborRead(bytes, q2, depth + 1); if (!k) return null;
      var val = cborRead(bytes, k.next, depth + 1); if (!val) return null;
      map[String(k.v)] = val;
      q2 = val.next;
    }
    return { v: map, next: q2 };
  }
  if (major === 6) return cborRead(bytes, p, depth + 1);
  if (major === 7) return { v: len, next: p };
  return null;
}

function waOriginOk(clientData) {
  try {
    var cd = JSON.parse(Utilities.newBlob(b64uToBytes(clientData)).getDataAsString());
    if (cd.type !== 'webauthn.create' && cd.type !== 'webauthn.get') return { ok: false };
    if (String(cd.origin) !== WA_ORIGIN) return { ok: false };
    return { ok: true, cd: cd };
  } catch (e) { return { ok: false }; }
}

function waStoreChallenge(id, kind) {
  var challenge = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var payload = JSON.stringify({ id: digitsOnly(id), kind: kind, at: Date.now() });
  CacheService.getScriptCache().put(WA_CHALLENGE_PREFIX + challenge, payload, WA_CHALLENGE_MINUTES * 60);
  return challenge;
}

function waTakeChallenge(challenge) {
  var key = WA_CHALLENGE_PREFIX + String(challenge || '');
  var raw = CacheService.getScriptCache().get(key);
  if (!raw) return null;
  CacheService.getScriptCache().remove(key);
  try { return JSON.parse(raw); } catch (e) { return null; }
}

// الخطوة الأولى في الدخول بالبصمة: تحدي لصاحب البصمة ده بس
function waBegin(req) {
  // من غير رقم بصمة: نفس فكرة دخول المسؤول — قايمة بكل الاعتمادات المسجّلة،
  // والموبايل يعرض اللي معاه، وصاحبه بيتعرف عليه من الاعتماد نفسه في waFinish.
  if (!String(req.id == null ? '' : req.id).trim()) {
    var everyone = waAll();
    if (!everyone.list.length) return jsonResponse({ status: 'no_biometric' });
    var allowAll = [];
    for (var a = 0; a < everyone.list.length; a++) allowAll.push(everyone.list[a].cred.credId);
    return jsonResponse({
      status: 'ok',
      challenge: waStoreChallenge('', 'get'),
      rpId: WA_RP_ID,
      allow: allowAll,
      timeout: 60000
    });
  }
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'wrong_password' });
  var id = digitsOnly(row.values[row.cols.id]);
  if (isBlocked(row.values[row.cols.blocked])) return jsonResponse({ status: 'blocked' });
  var cred = waGet(id);
  if (!cred) return jsonResponse({ status: 'no_biometric' });
  return jsonResponse({
    status: 'ok',
    challenge: waStoreChallenge(id, 'get'),
    rpId: WA_RP_ID,
    allow: [cred.credId],
    timeout: 60000
  });
}

// التحقق من التوقيع: هو ده المكان اللي بيقلب "بصمة" لكلام موثوق
// WebAuthn بيرجّع التوقيع DER (٧٠-٧٢ بايت)، والمكتبة عايزة ٦٤ بايت r||s
function derToCompact(sig) {
  if (!sig || !sig.length) return null;
  var b = [];
  for (var z = 0; z < sig.length; z++) b.push((sig[z] + 256) % 256);
  if (b.length === 64) return b;
  if (b.length < 8 || b[0] !== 0x30) return null;
  if (b[1] & 0x80) return null;
  if (2 + b[1] !== b.length) return null;
  var i = 2;
  if (b[i] !== 0x02) return null;
  var lr = b[i + 1];
  var r = b.slice(i + 2, i + 2 + lr);
  i = i + 2 + lr;
  if (b[i] !== 0x02) return null;
  var ls = b[i + 1];
  var s = b.slice(i + 2, i + 2 + ls);
  if (i + 2 + ls !== b.length) return null;
  while (r.length > 32 && r[0] === 0) r = r.slice(1);
  while (s.length > 32 && s[0] === 0) s = s.slice(1);
  if (r.length > 32 || s.length > 32) return null;
  var out = [];
  for (var a = 0; a < 32 - r.length; a++) out.push(0);
  for (var c = 0; c < r.length; c++) out.push(r[c]);
  for (var d = 0; d < 32 - s.length; d++) out.push(0);
  for (var e = 0; e < s.length; e++) out.push(s[e]);
  return out;
}
function waVerifyAssertion(cred, assertion) {
  var clientData = String(assertion.clientDataJSON || '');
  var authData = b64uToBytes(assertion.authenticatorData);
  var sig = b64uToBytes(assertion.signature);
  if (!clientData || !authData.length || !sig.length) return { ok: false, why: 'missing' };
  var cd = waOriginOk(clientData);
  if (!cd.ok) return { ok: false, why: 'origin' };
  // rpIdHash لازم يطابق النطاق بتاعنا
  var rpHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, WA_RP_ID);
  for (var i = 0; i < 32; i++) if (((rpHash[i] + 256) % 256) !== authData[i]) return { ok: false, why: 'rp' };
  var flags = authData[32];
  if (!(flags & 1)) return { ok: false, why: 'noup' };
  // التوقيع على: authenticatorData || sha256(clientDataJSON)
  // الهاش على بايتات clientDataJSON نفسها، مش على نص الـ base64
  var cdHashHex = WAP256.sha256Hex(bytesToHex(b64uToBytes(clientData)));
  var msgHash = WAP256.sha256Hex(bytesToHex(authData) + cdHashHex);
  var compact = derToCompact(sig);
  if (!compact) return { ok: false, why: 'bad_sig_der' };
  var okSig = false;
  try {
    okSig = WAP256.verifyHex(bytesToHex(compact), msgHash, cred.pubKey);
  } catch (e) { okSig = false; }
  if (!okSig) return { ok: false, why: 'signature' };
  var counter = ((authData[33] << 24) >>> 0) + (authData[34] << 16) + (authData[35] << 8) + authData[36];
  return { ok: true, counter: counter };
}

function waFinish(req) {
  var pending = waTakeChallenge(req.challenge);
  if (!pending) return jsonResponse({ status: 'expired' });
  var pendingId = digitsOnly(pending.id);
  if (!pendingId) {
    // التحدي اتصدر من غير رقم: صاحب الاعتماد بيتعرف من معرّف الاعتماد اللي رجع من الموبايل
    var sentCred = String((req.assertion && req.assertion.id) || '');
    var owner = sentCred ? waAll().byCred[sentCred] : '';
    if (!owner) {
      // البصمة اللي رجعت مش معروفة: بنسجل أول ٨ حروف، وهل هي بصمة مسؤول — عشان نعرف من غير تخمين
      try {
        var admHit = null;
        try { admHit = adminsByCredId(sentCred); } catch (e2) { admHit = null; }
        var admName = admHit && admHit.admin ? admHit.admin.name : '';
        logAction({ name: 'النظام' }, 'فشل دخول ببصمة الموبايل', '', 'السبب: cred_not_found · cred=' + (String(sentCred).slice(0, 8) || 'فاضي') + ' · ' + (admName ? ('بصمة مسؤول: ' + admName) : 'مش معروفة'));
      } catch (e) {}
      return jsonResponse({ status: 'unknown_credential' });
    }
    pendingId = owner;
  }
  var book = readSheet();
  var row = findRow(book, pendingId);
  if (!row) return jsonResponse({ status: 'wrong_password' });
  var id = digitsOnly(row.values[row.cols.id]);
  if (isBlocked(row.values[row.cols.blocked])) return jsonResponse({ status: 'blocked' });
  var cred = waGet(id);
  if (!cred) return jsonResponse({ status: 'no_biometric' });
  var check = waVerifyAssertion(cred, req.assertion || {});
  if (!check.ok) {
    var fail = registerFailure(id);
    try { recordFailure(buildEmployee(row.values, row.cols, book.header) || { name: '' }, id, fail.attempts); } catch (err) {}
    // السبب بيتسجل: من غيره كنا بنخمّن ليه البصمة ما اتعرفتش
    try { logAction({ name: 'النظام' }, 'فشل دخول ببصمة الموبايل', cellText(row.values[row.cols.name]) + ' (' + id + ')', 'السبب: ' + check.why); } catch (e) {}
    return jsonResponse({ status: fail.locked ? 'locked' : 'biometric_failed', why: check.why });
  }
  clearLock(id);
  cred.count = check.counter;
  waSave(id, cred);
  var emp = buildEmployee(row.values, row.cols, book.header);
  var changes = null;
  try {
    var p = props();
    var seenRaw = p.getProperty(seenKey(id));
    if (seenRaw) { try { changes = diffSnapshot(JSON.parse(seenRaw), emp); } catch (err) { changes = null; } }
    p.setProperty(seenKey(id), JSON.stringify(snapshotOf(emp)));
    ensureSheet(SIGNIN_SHEET, SIGNIN_HEADER).appendRow([stampCell(), id, emp.name]);
    bumpRev();
  } catch (err) {}
  var notice = null;
  try {
    var rawNote = props().getProperty(RENEW_NOTE_KEY + id);
    if (rawNote) { notice = JSON.parse(rawNote); props().deleteProperty(RENEW_NOTE_KEY + id); }
  } catch (e) { notice = null; }
  return jsonResponse({ status: 'ok', employee: emp, changes: changes, token: issueToken(id, emp), renewNotice: notice });
}

// تسجيل بصمة جديدة: لازم يكون داخل بحسابه الأول
function waRegisterBegin(req) {
  var who = resumeByToken(req.token);
  if (!who) return jsonResponse({ status: 'expired' });
  var id = digitsOnly(who.emp.id);
  try { logAction({ name: who.emp.name }, 'بدء تفعيل بصمة الموبايل', who.emp.name + ' (' + id + ')', 'challenge صدر'); } catch (e) {}
  return jsonResponse({
    status: 'ok',
    challenge: waStoreChallenge(id, 'create'),
    rp: { id: WA_RP_ID, name: 'رصيد الإجازات' },
    user: { id: bytesToB64u(('emp-' + id).split('').map(function (c) { return c.charCodeAt(0); })), name: who.emp.name || id, displayName: who.emp.name || id },
    timeout: 60000
  });
}

function parseAttestation(credential) {
  var cred = credential || {};
  var clientData = String(cred.clientDataJSON || '');
  var cd = waOriginOk(clientData);
  if (!cd.ok) return { ok: false, why: 'bad_origin' };
  var attBytes = b64uToBytes(cred.attestationObject);
  var top = cborRead(attBytes, 0, 0);
  if (!top || !top.v || !top.v.authData) return { ok: false, why: 'bad_attestation' };
  var authData = top.v.authData.v;
  if (!authData || !authData.length) return { ok: false, why: 'bad_attestation' };
  var rpHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, WA_RP_ID);
  for (var i = 0; i < 32; i++) if (((rpHash[i] + 256) % 256) !== authData[i]) return { ok: false, why: 'bad_rp' };
  var flags = authData[32];
  if (!(flags & 1)) return { ok: false, why: 'bad_flags' };
  if (!(flags & 0x40)) return { ok: false, why: 'no_attested_credential' };
  var p = 37 + 16;
  var credIdLen = (authData[p] << 8) | authData[p + 1];
  p += 2;
  var credId = authData.slice(p, p + credIdLen);
  p += credIdLen;
  var cose = cborRead(authData, p, 0);
  if (!cose || !cose.v) return { ok: false, why: 'bad_key' };
  var key = cose.v;
  var kty = key['1'] ? key['1'].v : null;
  // في COSE: 3 = الخوارزمية، -1 = المنحنى. كان بيقرا المنحنى من 3 فكان بيفشل دايمًا
  var alg = key['3'] ? key['3'].v : null;
  var crv = key['-1'] ? key['-1'].v : null;
  var x = key['-2'] ? key['-2'].v : null;
  var y = key['-3'] ? key['-3'].v : null;
  if (kty !== 2 || crv !== 1 || (alg !== null && alg !== -7) || !x || !y || x.length !== 32 || y.length !== 32) return { ok: false, why: 'bad_key' };
  var pub = [4].concat(x).concat(y);
  return { ok: true, credId: bytesToB64u(credId), pubKey: bytesToHex(pub) };
}

function waRegisterFinish(req) {
  var who = resumeByToken(req.token);
  if (!who) return jsonResponse({ status: 'expired' });
  var pending = waTakeChallenge(req.challenge);
  if (!pending || pending.kind !== 'create' || pending.id !== digitsOnly(who.emp.id)) {
    try { logAction({ name: 'النظام' }, 'فشل تفعيل بصمة الموبايل', who.emp.name + ' (' + digitsOnly(who.emp.id) + ')', 'السبب: expired'); } catch (e) {}
    return jsonResponse({ status: 'expired' });
  }
  var parsed = parseAttestation(req.credential || {});
  if (!parsed.ok) {
    try { logAction({ name: 'النظام' }, 'فشل تفعيل بصمة الموبايل', who.emp.name + ' (' + digitsOnly(who.emp.id) + ')', 'السبب: ' + parsed.why); } catch (e) {}
    return jsonResponse({ status: parsed.why });
  }
  waSave(digitsOnly(who.emp.id), { credId: parsed.credId, pubKey: parsed.pubKey, count: 0, added: new Date().toISOString() });
  try { logAction({ name: who.emp.name }, 'تفعيل بصمة الموبايل', who.emp.name + ' (' + digitsOnly(who.emp.id) + ')', ''); } catch (e) {}
  return jsonResponse({ status: 'ok' });
}

/* مسح بصمة الموبايل: الموظف يسجّل من جديد من موبايله.
   نفس حرص تصفير الكود: بيتسجل في السجل. */
function adminClearBiometric(req, who) {
  var book = readSheet();
  var row = findRow(book, req.id);
  if (!row) return jsonResponse({ status: 'not_found' });
  var id = digitsOnly(row.values[row.cols.id]);
  var had = waHas(id);
  waClear(id);
  logAction(who, 'مسح بصمة الموبايل', cellText(row.values[row.cols.name]) + ' (' + id + ')', had ? 'كانت مفعّلة' : 'ماكانتش مفعّلة');
  return jsonResponse({ status: 'ok', had: had });
}

// ================= بصمة الموبايل للمسؤول =================
// الاعتماد مربوط باسم المسؤول (الاسم في ورقة Admins)، مش برقم بصمة موظف.
// الاعتمادات منفصلة تماماً: مفيش اعتماد مسؤول يفتح حساب موظف ولا العكس.
var ADM_WA_PREFIX = 'admwa:';
var ADM_TOKEN_PREFIX = 'admt:';
var ADM_TOKEN_HOURS = 6;

function admWaGet(name) {
  try {
    var raw = props().getProperty(ADM_WA_PREFIX + String(name || '').trim());
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function admWaSave(name, obj) { props().setProperty(ADM_WA_PREFIX + String(name || '').trim(), JSON.stringify(obj)); }
function admWaClear(name) {
  try { props().deleteProperty(ADM_WA_PREFIX + String(name || '').trim()); return true; } catch (e) { return false; }
}

function adminsRows() {
  var sheet = adminsSheet();
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < values.length; r++) {
    out.push({ rowIndex: r, name: cellText(values[r][0]), active: isActive(values[r][2]), primary: isActive(values[r][3]) });
  }
  return out;
}

function adminsByCredId(credId) {
  var all = adminsRows();
  for (var i = 0; i < all.length; i++) {
    if (!all[i].active) continue;
    var cred = admWaGet(all[i].name);
    if (cred && cred.credId === credId) return { admin: all[i], cred: cred };
  }
  return null;
}

function issueAdminToken(admin) {
  var token = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  var rec = JSON.stringify({ name: admin.name, primary: !!admin.primary, at: Date.now() });
  try { CacheService.getScriptCache().put(ADM_TOKEN_PREFIX + token, rec, ADM_TOKEN_HOURS * 3600); } catch (e) {}
  try { props().setProperty(ADM_SESS_PREFIX + token, rec); } catch (e) {}
  sweepSessions();
  return token;
}

function resumeAdminToken(token) {
  if (!token) return null;
  var key = ADM_TOKEN_PREFIX + String(token);
  try {
    var raw = '';
    try { raw = CacheService.getScriptCache().get(key) || ''; } catch (e) { raw = ''; }
    if (!raw) {
      raw = props().getProperty(ADM_SESS_PREFIX + String(token)) || '';
      if (raw) { try { CacheService.getScriptCache().put(key, raw, ADM_TOKEN_HOURS * 3600); } catch (e) {} }
    }
    if (!raw) return null;
    var hit = JSON.parse(raw);
    if (!hit || !hit.name) return null;
    if (!hit.at) { hit.at = Date.now(); try { props().setProperty(ADM_SESS_PREFIX + String(token), JSON.stringify(hit)); } catch (e) {} }
    if (!sessAlive(hit.at)) {
      try { props().deleteProperty(ADM_SESS_PREFIX + String(token)); } catch (e) {}
      try { CacheService.getScriptCache().remove(key); } catch (e) {}
      return null;
    }
    // لو اتقفل أو اتشال بعد كده، التوكن ما ينفعش
    var all = adminsRows();
    for (var i = 0; i < all.length; i++) {
      if (all[i].name === hit.name && all[i].active) return { name: all[i].name, primary: all[i].primary };
    }
    return null;
  } catch (e) { return null; }
}

// الخطوة الأولى: تحدي لكل اعتمادات المسؤولين المفعّلين. مافيش اعتماد = مافيش قايمة.
function adminWaBegin(req) {
  var all = adminsRows();
  var allow = [];
  for (var i = 0; i < all.length; i++) {
    if (!all[i].active) continue;
    var cred = admWaGet(all[i].name);
    if (cred) allow.push(cred.credId);
  }
  if (!allow.length) {
    try { logAction({ name: 'النظام' }, 'فشل دخول ببصمة المسؤول', '', 'السبب: no_biometric'); } catch (e) {}
    return jsonResponse({ status: 'no_biometric' });
  }
  try { logAction({ name: 'النظام' }, 'بدء دخول ببصمة المسؤول', '', 'challenge صدر'); } catch (e) {}
  return jsonResponse({
    status: 'ok',
    challenge: waStoreChallenge('admin', 'adminget'),
    rpId: WA_RP_ID,
    allow: allow,
    timeout: 60000
  });
}

function adminWaFinish(req) {
  var pending = waTakeChallenge(req.challenge);
  if (!pending || pending.kind !== 'adminget') {
    try { logAction({ name: 'النظام' }, 'فشل دخول ببصمة المسؤول', '', 'السبب: expired'); } catch (e) {}
    return jsonResponse({ status: 'expired' });
  }
  var credId = String((req.assertion && req.assertion.id) || '');
  var hit = adminsByCredId(credId);
  if (!hit) {
    try { logAction({ name: 'النظام' }, 'فشل دخول ببصمة المسؤول', '', 'السبب: cred_not_found'); } catch (e) {}
    return jsonResponse({ status: 'no_biometric' });
  }
  var check = waVerifyAssertion(hit.cred, req.assertion || {});
  if (!check.ok) {
    registerAdminFailure();
    try { logAction({ name: 'النظام' }, 'فشل دخول ببصمة المسؤول', hit.admin.name, 'السبب: ' + check.why); } catch (e) {}
    return jsonResponse({ status: adminLocked() ? 'locked' : 'biometric_failed', why: check.why });
  }
  try { logAction({ name: hit.admin.name }, 'دخول مسؤول بالبصمة', hit.admin.name, ''); } catch (e) {}
  hit.cred.count = check.counter;
  admWaSave(hit.admin.name, hit.cred);
  clearAdminFailures();
  var token = issueAdminToken(hit.admin);
  var payload = bootPayload(hit.admin);
  payload.adminToken = token;
  return jsonResponse(payload);
}

function adminWaRegisterBegin(req, who) {
  if (!who) return jsonResponse({ status: 'wrong_admin' });
  try { logAction(who, 'بدء تفعيل بصمة المسؤول', who.name, 'challenge صدر'); } catch (e) {}
  return jsonResponse({
    status: 'ok',
    challenge: waStoreChallenge('admin', 'admincreate'),
    rp: { id: WA_RP_ID, name: 'رصيد الإجازات — لوحة التحكم' },
    user: {
      id: bytesToB64u(('admin-' + who.name).split('').map(function (c) { return c.charCodeAt(0); })),
      name: who.name,
      displayName: who.name
    },
    timeout: 60000
  });
}

function adminWaRegisterFinish(req, who) {
  if (!who) return jsonResponse({ status: 'wrong_admin' });
  var pending = waTakeChallenge(req.challenge);
  if (!pending || pending.kind !== 'admincreate') {
    try { logAction({ name: 'النظام' }, 'فشل تفعيل بصمة المسؤول', who.name, 'السبب: expired'); } catch (e) {}
    return jsonResponse({ status: 'expired' });
  }
  var parsed = parseAttestation(req.credential || {});
  if (!parsed.ok) {
    try { logAction({ name: 'النظام' }, 'فشل تفعيل بصمة المسؤول', who.name, 'السبب: ' + parsed.why); } catch (e) {}
    return jsonResponse({ status: parsed.why });
  }
  admWaSave(who.name, { credId: parsed.credId, pubKey: parsed.pubKey, count: 0, added: new Date().toISOString() });
  logAction(who, 'تفعيل بصمة الموبايل للمسؤول', who.name, '');
  return jsonResponse({ status: 'ok' });
}

/* مسح بصمة مسؤول. الأساسي يقدر يمسح أي حد، وأي مسؤول يقدر يمسح بصمته هو.
   ده باب الخروج لو الموبايل ضاع: الكود لسه شغال، والأساسي يقدر يمسح البصمة. */
function adminWaClear(req, who) {
  if (!who) return jsonResponse({ status: 'wrong_admin' });
  var name = String(req.name == null ? '' : req.name).trim() || who.name;
  if (name !== who.name && !who.primary) return jsonResponse({ status: 'not_allowed' });
  var had = !!admWaGet(name);
  admWaClear(name);
  logAction(who, 'مسح بصمة الموبايل للمسؤول', name, had ? 'كانت مفعّلة' : 'ماكانتش مفعّلة');
  return jsonResponse({ status: 'ok', had: had });
}

// ================= ECDSA P-256 (noble-curves, MIT) =================
var WAP256 = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod2) => __copyProps(__defProp({}, "__esModule", { value: true }), mod2);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // entry.js
  var entry_exports = {};
  __export(entry_exports, {
    sha256Hex: () => sha256Hex,
    verifyHex: () => verifyHex
  });

  // node_modules/@noble/hashes/_u64.js
  var fromNumH = (n) => n / 2 ** 32 | 0;
  var fromNumL = (n) => n >>> 0;
  function setU64FromNum(view, byteOffset, n, isLE) {
    const h = fromNumH(n);
    const l = fromNumL(n);
    view.setUint32(byteOffset, isLE ? l : h, isLE);
    view.setUint32(byteOffset + 4, isLE ? h : l, isLE);
  }

  // node_modules/@noble/hashes/utils.js
  function isBytes(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
  }
  var atitle = (title) => title ? `"${title}" ` : "";
  function anumber(n, title = "") {
    if (typeof n !== "number")
      throw new TypeError(atitle(title) + "expected number, got " + typeof n);
    if (!Number.isSafeInteger(n) || n < 0)
      throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
    return n;
  }
  function _checkOutputLength(length, title = "outputLen") {
    anumber(length, title);
    if (length >= 2 ** 29)
      throw new RangeError(atitle(title) + "expected fewer than 2^29 bytes");
    return length;
  }
  function abool(value, title = "") {
    if (typeof value !== "boolean")
      throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
    return value;
  }
  function abytes(value, length, title = "") {
    if (isBytes(value) && (length === void 0 || value.length === length))
      return value;
    if (length !== void 0)
      anumber(length, "length");
    const bytes = isBytes(value);
    const ofLen = length !== void 0 ? ` of length ${length}` : "";
    const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
    const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
    if (!bytes)
      throw new TypeError(message);
    throw new RangeError(message);
  }
  function ahash(h) {
    if (typeof h !== "function" || typeof h.create !== "function")
      throw new TypeError("expected hash wrapped by utils.createHasher");
    if (Object.prototype.hasOwnProperty.call(h, "tupleMode") && h.tupleMode)
      throw new TypeError("expected a byte-stream hash");
    anumber(h.outputLen);
    anumber(h.blockLen);
    if (h.outputLen < 1 || h.blockLen < 1)
      throw new Error("hash blockLen / outputLen must be >= 1");
  }
  function aexists(instance, checkFinished = true) {
    if (checkFinished !== true && checkFinished !== false)
      throw new TypeError('"checkFinished" expected boolean, got type=' + typeof checkFinished);
    if (instance.destroyed)
      throw new Error("hash was destroyed");
    if (checkFinished && instance.finished)
      throw new Error("digest() was already called");
  }
  function aoutput(out, instance) {
    abytes(out, void 0, "output");
    const min = instance.outputLen;
    if (!(out.length >= min)) {
      throw new RangeError('"output" expected length >= ' + min);
    }
  }
  function clean(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  function createView(arr) {
    return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  var hasHexBuiltin = /* @__PURE__ */ (() => (
    // @ts-ignore
    typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
  ))();
  var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  function bytesToHex(bytes) {
    abytes(bytes);
    if (hasHexBuiltin)
      return bytes.toHex();
    const batch = [];
    let hex = "";
    for (const byte of bytes) {
      batch.push(hexes[byte]);
      if (batch.length === 4096) {
        hex += batch.join("");
        batch.length = 0;
      }
    }
    return hex + batch.join("");
  }
  function asciiToBase16(ch) {
    return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
  }
  function hexToBytes(hex) {
    if (typeof hex !== "string")
      throw new TypeError("hex string expected, got " + typeof hex);
    if (hasHexBuiltin) {
      try {
        return Uint8Array.fromHex(hex);
      } catch (error) {
        if (error instanceof SyntaxError)
          throw new RangeError(error.message);
        throw error;
      }
    }
    const hl = hex.length;
    const al = hl / 2;
    if (hl % 2)
      throw new RangeError("hex string expected, got unpadded hex of length " + hl);
    const array = new Uint8Array(al);
    for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
      const n1 = asciiToBase16(hex.charCodeAt(hi));
      const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
      if (n1 === void 0 || n2 === void 0) {
        const char = hex[hi] + hex[hi + 1];
        throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
      }
      array[ai] = n1 * 16 + n2;
    }
    return array;
  }
  function concatBytes(...arrays) {
    let sum = 0;
    for (let i = 0; i < arrays.length; i++) {
      const a = arrays[i];
      abytes(a);
      sum += a.length;
    }
    const res = new Uint8Array(sum);
    for (let i = 0, pad = 0; i < arrays.length; i++) {
      const a = arrays[i];
      res.set(a, pad);
      pad += a.length;
    }
    return res;
  }
  function _hashOnce(hash, message) {
    try {
      _checkOutputLength(hash.outputLen);
      return hash.update(message).digest();
    } catch (error) {
      hash.destroy();
      throw error;
    }
  }
  function _digestOutput(hash) {
    let out;
    try {
      out = new Uint8Array(_checkOutputLength(hash.outputLen));
      hash.digestInto(out);
      return out;
    } catch (error) {
      if (out)
        clean(out);
      hash.destroy();
      throw error;
    }
  }
  function _wrapShortHash(stateful, maxLen, direct, onlyDefaultOpts = false) {
    const U8_PROTOTYPE = Uint8Array.prototype;
    const GET_PROTOTYPE = Object.getPrototypeOf;
    const IS_VIEW = ArrayBuffer.isView;
    const HAS_OWN = Object.prototype.hasOwnProperty;
    const GET_TAG = Object.getOwnPropertyDescriptor(GET_PROTOTYPE(U8_PROTOTYPE), Symbol.toStringTag).get;
    const oneShot = (msg, opts) => (
      // These intrinsic checks cannot invoke input-controlled code: Proxies fail isView before
      // getPrototypeOf, while subclasses, Buffer, cross-realm views, and forged metadata stay on the
      // stateful path. Passing all checks guarantees a plain Uint8Array, so abytes(msg) is skipped.
      onlyDefaultOpts && opts !== void 0 || !IS_VIEW(msg) || GET_PROTOTYPE(msg) !== U8_PROTOTYPE || GET_TAG.call(msg) !== "Uint8Array" || HAS_OWN.call(msg, "length") || HAS_OWN.call(msg, "buffer") || HAS_OWN.call(msg, "byteOffset") || HAS_OWN.call(msg, "byteLength") || msg.length > maxLen ? stateful(msg, opts) : direct(msg, msg.length)
    );
    return Object.freeze(Object.assign(oneShot, stateful));
  }
  function _initHasher(hashC, hashCons, info) {
    const tmp = hashCons(void 0);
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.canXOF = tmp.canXOF;
    hashC.create = (opts) => hashCons(opts);
    if (info)
      Object.assign(hashC, info);
    return Object.freeze(hashC);
  }
  function _createHasher(hashCons, info) {
    const hashC = (msg, opts) => {
      const h = hashCons(opts);
      try {
        return h.update(msg).digest();
      } catch (error) {
        h.destroy();
        throw error;
      }
    };
    return _initHasher(hashC, hashCons, info);
  }
  function randomBytes(bytesLength = 32) {
    anumber(bytesLength, "bytesLength");
    const cr = typeof globalThis === "object" ? globalThis.crypto : null;
    if (typeof cr?.getRandomValues !== "function")
      throw new Error("crypto.getRandomValues must be defined");
    if (bytesLength > 65536)
      throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
    return cr.getRandomValues(new Uint8Array(bytesLength));
  }
  var oidNist = (suffix) => ({
    // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
    // Larger suffix values would need base-128 OID encoding and a different length byte.
    oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
  });

  // node_modules/@noble/hashes/_md.js
  var HashMD = class {
    constructor(blockLen, outputLen, padOffset, isLE) {
      __publicField(this, "blockLen");
      __publicField(this, "outputLen");
      __publicField(this, "canXOF", false);
      __publicField(this, "padOffset");
      __publicField(this, "isLE");
      // For partial updates less than block size
      __publicField(this, "buffer");
      __publicField(this, "view");
      __publicField(this, "finished", false);
      __publicField(this, "length", 0);
      __publicField(this, "pos", 0);
      __publicField(this, "destroyed", false);
      anumber(blockLen, "blockLen");
      anumber(outputLen, "outputLen");
      anumber(padOffset, "padOffset");
      abool(isLE, "isLE");
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView(this.buffer);
    }
    update(data) {
      aexists(this);
      abytes(data);
      const { view, buffer, blockLen } = this;
      const len = data.length;
      let processed = false;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          if (len - pos < 2 * blockLen && data.byteLength - pos >= blockLen) {
            buffer.set(len === blockLen ? data : data.subarray(pos, pos + blockLen));
            this.process(view, 0);
            buffer.fill(0);
            pos += blockLen;
            processed = true;
            continue;
          }
          const dataView = createView(data);
          for (; blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          processed = true;
          continue;
        }
        buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
          processed = true;
        }
      }
      this.length += data.length;
      if (processed)
        this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      buffer.fill(0, pos);
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        buffer.fill(0);
      }
      setU64FromNum(view, blockLen - 8, this.length * 8, isLE);
      this.process(view, 0);
      this.roundClean();
      const len = this.outputLen;
      const outLen = len / 4;
      const state = this.get();
      if (len % 4 || outLen > state.length)
        throw new Error("invalid outputLen");
      for (let i = 0, p = 0; i < outLen; i++, p += 4) {
        const w = state[i];
        if (isLE) {
          out[p] = w;
          out[p + 1] = w >>> 8;
          out[p + 2] = w >>> 16;
          out[p + 3] = w >>> 24;
        } else {
          out[p] = w >>> 24;
          out[p + 1] = w >>> 16;
          out[p + 2] = w >>> 8;
          out[p + 3] = w;
        }
      }
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneIntoMeta(to) {
      const { buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (pos)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  function _primeRoots(out, fn, check) {
    let h = 0;
    for (let p = 2, i = 0; i < out.length; p++) {
      let d = 2;
      while (p % d)
        d++;
      if (d === p) {
        const w = fn(p) % 1 * 2 ** 32 | 0;
        out[i++] = w;
        h = (h << 5) - h + w | 0;
      }
    }
    if (h !== check)
      throw new Error("invalid SHA2 constants");
    return out;
  }
  var SHA256_IV = /* @__PURE__ */ _primeRoots(
    /* @__PURE__ */ new Uint32Array(8),
    Math.sqrt,
    -1516613119
  );

  // node_modules/@noble/hashes/sha2.js
  var SHA256_K = /* @__PURE__ */ _primeRoots(
    /* @__PURE__ */ new Int32Array(64),
    Math.cbrt,
    -366505483
  );
  var SHA256_W = /* @__PURE__ */ new Int32Array(/* @__PURE__ */ new ArrayBuffer(64));
  var sha256OneShotBusy = false;
  function setBig32(out, pos, word) {
    out[pos] = word >>> 24;
    out[pos + 1] = word >>> 16;
    out[pos + 2] = word >>> 8;
    out[pos + 3] = word;
  }
  var SHA256_S = /* @__PURE__ */ new Int32Array(8);
  function sha256Compress(S, W) {
    let A = S[0], B = S[1], C = S[2], D = S[3], E = S[4], F = S[5], G = S[6], H = S[7];
    let T1 = 0, T2 = 0;
    for (let i = 0; i < 64; i += 2) {
      const j = i & 15;
      let w0 = W[j];
      if (i >= 16) {
        const W15 = W[j + 1 & 15], W2 = W[j + 14 & 15];
        w0 = (w0 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
        W[j] = w0;
      }
      T1 = ((H + SHA256_K[i] | 0) + w0 | 0) + (G ^ E & (F ^ G)) | 0;
      T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
      T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
      H = G;
      G = F;
      F = E;
      E = D + T1 | 0;
      D = C;
      C = B;
      B = A;
      A = T1 + T2 | 0;
      const j1 = i + 1 & 15;
      let w1 = W[j1];
      if (i >= 16) {
        const W15 = W[j1 + 1 & 15], W2 = W[j1 + 14 & 15];
        w1 = (w1 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j1 + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
        W[j1] = w1;
      }
      T1 = ((H + SHA256_K[i + 1] | 0) + w1 | 0) + (G ^ E & (F ^ G)) | 0;
      T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
      T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
      H = G;
      G = F;
      F = E;
      E = D + T1 | 0;
      D = C;
      C = B;
      B = A;
      A = T1 + T2 | 0;
    }
    S[0] = A + S[0] | 0;
    S[1] = B + S[1] | 0;
    S[2] = C + S[2] | 0;
    S[3] = D + S[3] | 0;
    S[4] = E + S[4] | 0;
    S[5] = F + S[5] | 0;
    S[6] = G + S[6] | 0;
    S[7] = H + S[7] | 0;
  }
  function sha256OneShotCore(input, len, IV, outputLen, W, S) {
    S.set(IV);
    for (let start = 0; ; start += 64) {
      const blockLen = Math.min(64, Math.max(0, len - start));
      let pos = 0;
      for (; pos + 4 <= blockLen; pos += 4) {
        const offset = start + pos;
        W[pos >>> 2] = input[offset] << 24 | input[offset + 1] << 16 | input[offset + 2] << 8 | input[offset + 3];
      }
      for (let i = pos >>> 2; i < 16; i++)
        W[i] = 0;
      let word = 0;
      let shift = 24;
      for (; pos < blockLen; pos++, shift -= 8)
        word |= input[start + pos] << shift;
      if (len >= start && blockLen < 64)
        W[pos >>> 2] = word | 128 << shift;
      const last = len - start < 56;
      if (last)
        W[15] = len * 8;
      sha256Compress(S, W);
      if (last)
        break;
    }
    const out = new Uint8Array(outputLen);
    for (let pos = 0; pos < outputLen; pos += 4)
      setBig32(out, pos, S[pos >>> 2]);
    return out;
  }
  function sha256HashOneShot(input, len, IV, outputLen) {
    const shared = !sha256OneShotBusy;
    const W = shared ? SHA256_W : new Int32Array(16);
    const S = shared ? SHA256_S : new Int32Array(8);
    if (shared)
      sha256OneShotBusy = true;
    try {
      return sha256OneShotCore(input, len, IV, outputLen, W, S);
    } finally {
      for (let i = 0; i < 16; i++)
        W[i] = 0;
      for (let i = 0; i < 8; i++)
        S[i] = 0;
      if (shared)
        sha256OneShotBusy = false;
    }
  }
  function sha256Wrap(stateful, IV) {
    const outputLen = stateful.outputLen;
    return _wrapShortHash(stateful, 119, (input, len) => sha256HashOneShot(input, len, IV, outputLen));
  }
  var SHA2_32B = class extends HashMD {
    constructor(outputLen, IV) {
      super(64, outputLen, 8, false);
      // Chaining value in one Int32Array(8), updated in place by the shared sha256Compress().
      __publicField(this, "S");
      const S = new Int32Array(8);
      S.set(IV);
      this.S = S;
    }
    get() {
      return this.S;
    }
    _cloneInto(to) {
      (to || (to = new this.constructor())).S.set(this.S);
      return this._cloneIntoMeta(to);
    }
    process(view, offset) {
      for (let i = 0; i < 16; i++, offset += 4)
        SHA256_W[i] = view.getInt32(offset, false);
      sha256Compress(this.S, SHA256_W);
    }
    roundClean() {
      for (let i = 0; i < 16; i++)
        SHA256_W[i] = 0;
    }
    destroy() {
      this.destroyed = true;
      this.buffer.fill(0);
      for (let i = 0; i < 8; i++)
        this.S[i] = 0;
    }
  };
  var _SHA256 = class extends SHA2_32B {
    constructor() {
      super(32, SHA256_IV);
    }
  };
  var sha256 = /* @__PURE__ */ sha256Wrap(
    /* @__PURE__ */ _createHasher(() => new _SHA256(), /* @__PURE__ */ oidNist(1)),
    SHA256_IV
  );

  // node_modules/@noble/curves/utils.js
  function aarray(item, title, inner = () => {
  }) {
    if (!Array.isArray(item))
      throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
    for (let i = 0; i < item.length; i++)
      inner(item[i], `${title}[${i}]`);
    return item;
  }
  var abytes2 = (value, length, title) => abytes(value, length, title);
  var anumber2 = anumber;
  function astring(value, title = "") {
    if (typeof value !== "string") {
      const prefix = title && `"${title}" `;
      throw new TypeError(prefix + "expected string, got type=" + typeof value);
    }
    return value;
  }
  function aobject(value, title = "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value) || ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== "[object Object]")
      throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
    return value;
  }
  var hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function _getOwnOption(options, key) {
    const o = options;
    if (hasOwn(o, key))
      return options[key];
    if (!(key in o))
      return void 0;
    for (let p = Object.getPrototypeOf(o); p !== null; p = Object.getPrototypeOf(p)) {
      if (!hasOwn(p, key))
        continue;
      if (p === Object.prototype)
        return void 0;
      throw new TypeError(`param "${String(key)}" is invalid: expected own property`);
    }
    return void 0;
  }
  function afunction(value, title) {
    if (typeof value !== "function")
      throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
    return value;
  }
  var bytesToHex2 = bytesToHex;
  var concatBytes2 = (...arrays) => concatBytes(...arrays);
  var hexToBytes2 = (hex) => hexToBytes(hex);
  var isBytes2 = isBytes;
  var randomBytes2 = (bytesLength) => randomBytes(bytesLength);
  var _0n = /* @__PURE__ */ BigInt(0);
  var _1n = /* @__PURE__ */ BigInt(1);
  var atitle2 = (title) => title ? `"${title}" ` : "";
  function abool2(value, title = "") {
    if (typeof value !== "boolean")
      throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
    return value;
  }
  function abignumber(n) {
    if (typeof n === "bigint") {
      if (!isPosBig(n))
        throw new RangeError("positive bigint expected, got " + n);
    } else
      anumber2(n);
    return n;
  }
  function asafenumber(value, title = "") {
    if (typeof value !== "number") {
      const prefix = title && `"${title}" `;
      throw new TypeError(prefix + "expected number, got type=" + typeof value);
    }
    if (!Number.isSafeInteger(value)) {
      const prefix = title && `"${title}" `;
      throw new RangeError(prefix + "expected safe integer, got " + value);
    }
  }
  function numberToHexUnpadded(num) {
    const hex = abignumber(num).toString(16);
    return hex.length & 1 ? "0" + hex : hex;
  }
  function hexToNumber(hex) {
    if (typeof hex !== "string")
      throw new TypeError("hex string expected, got " + typeof hex);
    return hex === "" ? _0n : BigInt("0x" + hex);
  }
  function bytesToNumberBE(bytes) {
    return hexToNumber(bytesToHex(bytes));
  }
  function bytesToNumberLE(bytes) {
    return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
  }
  function numberToBytesBE(n, len) {
    anumber(len);
    if (len === 0)
      throw new Error("zero output length is invalid");
    n = abignumber(n);
    const expectedLen = len * 2;
    const hex = n.toString(16);
    if (hex.length > expectedLen)
      throw new RangeError("number is too large");
    return hexToBytes(hex.padStart(expectedLen, "0"));
  }
  function numberToBytesLE(n, len) {
    return numberToBytesBE(n, len).reverse();
  }
  function copyBytes(bytes) {
    return Uint8Array.from(abytes2(bytes));
  }
  function isPosBig(n) {
    return typeof n === "bigint" && _0n <= n;
  }
  function inRange(n, min, max) {
    return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
  }
  function aInRange(title, n, min, max) {
    if (!inRange(n, min, max))
      throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
  }
  function bitLen(n) {
    if (n < _0n)
      throw new Error("expected non-negative bigint, got " + n);
    return n === _0n ? 0 : n.toString(2).length;
  }
  var bitMask = (n) => {
    anumber2(n, "n");
    return (_1n << BigInt(n)) - _1n;
  };
  function createHmacDrbg(hashLen, qByteLen, hmacFn) {
    anumber(hashLen, "hashLen");
    anumber(qByteLen, "qByteLen");
    if (typeof hmacFn !== "function")
      throw new TypeError("hmacFn must be a function");
    const u8n = (len) => new Uint8Array(len);
    const NULL = Uint8Array.of();
    const byte0 = Uint8Array.of(0);
    const byte1 = Uint8Array.of(1);
    const _maxDrbgIters = 1e3;
    let v = u8n(hashLen);
    let k = u8n(hashLen);
    let i = 0;
    const reset = () => {
      v.fill(1);
      k.fill(0);
      i = 0;
    };
    const h = (...msgs) => hmacFn(k, concatBytes2(v, ...msgs));
    const reseed = (seed = NULL) => {
      k = h(byte0, seed);
      v = h();
      if (seed.length === 0)
        return;
      k = h(byte1, seed);
      v = h();
    };
    const gen = () => {
      if (i++ >= _maxDrbgIters)
        throw new Error("drbg: tried max amount of iterations");
      let len = 0;
      const out = [];
      while (len < qByteLen) {
        v = h();
        const sl = v.slice();
        out.push(sl);
        len += v.length;
      }
      return concatBytes2(...out);
    };
    const genUntil = (seed, pred) => {
      reset();
      reseed(seed);
      let res = void 0;
      while ((res = pred(gen())) === void 0)
        reseed();
      reset();
      return res;
    };
    return genUntil;
  }
  function validateObject(object, fields = {}, optFields = {}, title = "object") {
    aobject(object, title);
    aobject(fields, "fields");
    aobject(optFields, "optFields");
    function checkField(fieldName, expectedType, isOpt) {
      const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
      let val;
      if (!isOpt && expectedType === "function") {
        val = object[fieldName];
      } else {
        try {
          val = _getOwnOption(object, fieldName);
        } catch {
          throw new TypeError(`${label} is invalid: expected own property`);
        }
      }
      if (isOpt && val === void 0)
        return;
      const current = typeof val;
      if (current !== expectedType || val === null)
        throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
    }
    const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
    iter(fields, false);
    iter(optFields, true);
  }

  // node_modules/@noble/curves/abstract/modular.js
  var _0n2 = /* @__PURE__ */ BigInt(0);
  var _1n2 = /* @__PURE__ */ BigInt(1);
  var _2n = /* @__PURE__ */ BigInt(2);
  var _3n = /* @__PURE__ */ BigInt(3);
  var _4n = /* @__PURE__ */ BigInt(4);
  var _5n = /* @__PURE__ */ BigInt(5);
  var _7n = /* @__PURE__ */ BigInt(7);
  var _8n = /* @__PURE__ */ BigInt(8);
  var _9n = /* @__PURE__ */ BigInt(9);
  var _15n = /* @__PURE__ */ BigInt(15);
  var _16n = /* @__PURE__ */ BigInt(16);
  var POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
  function mod(a, b) {
    if (b <= _0n2)
      throw new Error("mod: expected positive modulus, got " + b);
    const result = a % b;
    return result >= _0n2 ? result : b + result;
  }
  function pow(num, power, modulo) {
    if (modulo <= _1n2)
      throw new Error("pow: expected modulus > 1, got " + modulo);
    if (typeof power !== "bigint")
      throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
    if (power < _0n2)
      throw new Error("invalid exponent, negatives unsupported");
    if (power === _0n2)
      return _1n2;
    if (power === _1n2)
      return num;
    let d = num % modulo;
    if (d < _0n2)
      d += modulo;
    if (power < POW_WINDOWED_MIN) {
      let p2 = _1n2;
      while (power > _0n2) {
        if (power & _1n2)
          p2 = p2 * d % modulo;
        d = d * d % modulo;
        power >>= _1n2;
      }
      return p2;
    }
    const digits = [];
    while (power > _0n2) {
      digits.push(Number(power & _15n));
      power >>= _4n;
    }
    const table = new Array(16);
    table[0] = _1n2;
    table[1] = d;
    for (let i = 2; i < 16; i++)
      table[i] = table[i - 1] * d % modulo;
    let p = table[digits[digits.length - 1]];
    for (let w = digits.length - 2; w >= 0; w--) {
      p = p * p % modulo;
      p = p * p % modulo;
      p = p * p % modulo;
      p = p * p % modulo;
      const digit = digits[w];
      if (digit !== 0)
        p = p * table[digit] % modulo;
    }
    return p;
  }
  function invert(number, modulo) {
    if (number === _0n2)
      throw new Error("invert: expected non-zero number");
    if (modulo <= _1n2)
      throw new Error("invert: expected modulus > 1, got " + modulo);
    let a = mod(number, modulo);
    let b = modulo;
    let x = _0n2, u = _1n2;
    while (a !== _0n2) {
      const q = b / a;
      const r = b - a * q;
      const m = x - u * q;
      b = a, a = r, x = u, u = m;
    }
    const gcd = b;
    if (gcd !== _1n2)
      throw new Error("invert: does not exist");
    return mod(x, modulo);
  }
  function invertCt(a, prime) {
    if (prime <= _1n2)
      throw new Error("invertCt: expected prime modulus > 1, got " + prime);
    const an = mod(a, prime);
    if (an === _0n2)
      throw new Error("invertCt: expected non-zero number");
    const inverse = pow(an, prime - _2n, prime);
    if (mod(an * inverse, prime) !== _1n2)
      throw new Error("invertCt: does not exist");
    return inverse;
  }
  function assertIsSquare(Fp, root, n) {
    const F = Fp;
    if (!F.eql(F.sqr(root), n))
      throw new Error("Cannot find square root");
  }
  function aoddModulus(order, fnName) {
    if ((order & _1n2) === _0n2)
      throw new Error(fnName + ": expected odd modulus, got " + order);
  }
  function sqrt3mod4(Fp, n) {
    const F = Fp;
    const p1div4 = (F.ORDER + _1n2) / _4n;
    const root = F.pow(n, p1div4);
    assertIsSquare(F, root, n);
    return root;
  }
  function sqrt5mod8(Fp, n) {
    const F = Fp;
    const p5div8 = (F.ORDER - _5n) / _8n;
    const n2 = F.mul(n, _2n);
    const v = F.pow(n2, p5div8);
    const nv = F.mul(n, v);
    const i = F.mul(F.mul(nv, _2n), v);
    const root = F.mul(nv, F.sub(i, F.ONE));
    assertIsSquare(F, root, n);
    return root;
  }
  function sqrt9mod16(P) {
    const Fp_ = Field(P);
    const tn = tonelliShanks(P);
    const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
    const c2 = tn(Fp_, c1);
    const c3 = tn(Fp_, Fp_.neg(c1));
    const c4 = (P + _7n) / _16n;
    return ((Fp, n) => {
      const F = Fp;
      let tv1 = F.pow(n, c4);
      let tv2 = F.mul(tv1, c1);
      const tv3 = F.mul(tv1, c2);
      const tv4 = F.mul(tv1, c3);
      const e1 = F.eql(F.sqr(tv2), n);
      const e2 = F.eql(F.sqr(tv3), n);
      tv1 = F.cmov(tv1, tv2, e1);
      tv2 = F.cmov(tv4, tv3, e2);
      const e3 = F.eql(F.sqr(tv2), n);
      const root = F.cmov(tv1, tv2, e3);
      assertIsSquare(F, root, n);
      return root;
    });
  }
  function tonelliShanks(P) {
    if (P < _3n)
      throw new Error("sqrt is not defined for small field");
    aoddModulus(P, "tonelliShanks");
    let Q = P - _1n2;
    let S = 0;
    while (Q % _2n === _0n2) {
      Q /= _2n;
      S++;
    }
    let Z = _2n;
    const _Fp = Field(P);
    while (FpLegendre(_Fp, Z) === 1) {
      if (Z++ > 1e3)
        throw new Error("Cannot find square root: probably non-prime P");
    }
    if (S === 1)
      return sqrt3mod4;
    let cc = _Fp.pow(Z, Q);
    const Q1div2 = (Q + _1n2) / _2n;
    return function tonelliSlow(Fp, n) {
      const F = Fp;
      if (F.is0(n))
        return n;
      if (FpLegendre(F, n) !== 1)
        throw new Error("Cannot find square root");
      let M = S;
      let c = F.mul(F.ONE, cc);
      let t = F.pow(n, Q);
      let R = F.pow(n, Q1div2);
      while (!F.eql(t, F.ONE)) {
        if (F.is0(t))
          throw new Error("Cannot find square root: probably non-prime P");
        let i = 1;
        let t_tmp = F.sqr(t);
        while (!F.eql(t_tmp, F.ONE)) {
          i++;
          t_tmp = F.sqr(t_tmp);
          if (i === M)
            throw new Error("Cannot find square root");
        }
        const exponent = _1n2 << BigInt(M - i - 1);
        const b = F.pow(c, exponent);
        M = i;
        c = F.sqr(b);
        t = F.mul(t, c);
        R = F.mul(R, b);
      }
      return R;
    };
  }
  function FpSqrt(P) {
    aoddModulus(P, "Fp.sqrt");
    if (P % _4n === _3n)
      return sqrt3mod4;
    if (P % _8n === _5n)
      return sqrt5mod8;
    if (P % _16n === _9n)
      return sqrt9mod16(P);
    return tonelliShanks(P);
  }
  var FIELD_FIELDS = [
    "create",
    "isValid",
    "is0",
    "neg",
    "inv",
    "sqrt",
    "sqr",
    "eql",
    "add",
    "sub",
    "mul",
    "pow",
    "div",
    "addN",
    "subN",
    "mulN",
    "sqrN"
  ];
  function validateField(field) {
    aobject(field, "field");
    if (typeof field.ORDER !== "bigint")
      throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field.ORDER);
    asafenumber(field.BYTES, "BYTES");
    asafenumber(field.BITS, "BITS");
    for (const name of FIELD_FIELDS)
      afunction(field[name], "field." + name);
    if (field.BYTES < 1 || field.BITS < 1)
      throw new Error("invalid field: expected BYTES/BITS > 0");
    if (field.ORDER <= _1n2)
      throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
    return field;
  }
  function FpInvertBatch(Fp, nums, passZero = false) {
    validateField(Fp);
    aarray(nums, "nums");
    abool2(passZero, "passZero");
    const F = Fp;
    const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
    const multipliedAcc = nums.reduce((acc, num, i) => {
      if (F.is0(num))
        return acc;
      inverted[i] = acc;
      return F.mul(acc, num);
    }, F.ONE);
    const invertedAcc = F.inv(multipliedAcc);
    nums.reduceRight((acc, num, i) => {
      if (F.is0(num))
        return acc;
      inverted[i] = F.mul(acc, inverted[i]);
      return F.mul(acc, num);
    }, invertedAcc);
    return inverted;
  }
  function FpLegendre(Fp, n) {
    validateField(Fp);
    const F = Fp;
    aoddModulus(F.ORDER, "FpLegendre");
    const p1mod2 = (F.ORDER - _1n2) / _2n;
    const powered = F.pow(n, p1mod2);
    const yes = F.eql(powered, F.ONE);
    const zero = F.eql(powered, F.ZERO);
    const no = F.eql(powered, F.neg(F.ONE));
    if (!yes && !zero && !no)
      throw new Error("invalid Legendre symbol result");
    return yes ? 1 : zero ? 0 : -1;
  }
  function nLength(n, nBitLength) {
    if (nBitLength !== void 0)
      anumber2(nBitLength);
    if (n <= _0n2)
      throw new Error("invalid n length: expected positive n, got " + n);
    if (nBitLength !== void 0 && nBitLength < 1)
      throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
    const bits = bitLen(n);
    if (nBitLength !== void 0 && nBitLength < bits)
      throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
    const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
    const nByteLength = Math.ceil(_nBitLength / 8);
    return { nBitLength: _nBitLength, nByteLength };
  }
  var FIELD_SQRT = /* @__PURE__ */ new WeakMap();
  var _Field = class {
    constructor(ORDER, opts = {}) {
      __publicField(this, "ORDER");
      __publicField(this, "BITS");
      __publicField(this, "BYTES");
      __publicField(this, "isLE");
      __publicField(this, "ZERO", _0n2);
      __publicField(this, "ONE", _1n2);
      __publicField(this, "_lengths");
      __publicField(this, "_mod");
      if (ORDER <= _1n2)
        throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
      let _nbitLength = void 0;
      this.isLE = false;
      validateObject(opts, {}, {
        BITS: "number",
        sqrt: "function",
        isLE: "boolean",
        allowedLengths: "object",
        modFromBytes: "boolean"
      });
      const BITS = _getOwnOption(opts, "BITS");
      const sqrt = _getOwnOption(opts, "sqrt");
      const isLE = _getOwnOption(opts, "isLE");
      const allowedLengths = _getOwnOption(opts, "allowedLengths");
      const modFromBytes = _getOwnOption(opts, "modFromBytes");
      if (typeof BITS === "number")
        _nbitLength = BITS;
      if (typeof sqrt === "function")
        Object.defineProperty(this, "sqrt", { value: sqrt, enumerable: true });
      if (typeof isLE === "boolean")
        this.isLE = isLE;
      if (allowedLengths)
        this._lengths = Object.freeze(allowedLengths.slice());
      if (typeof modFromBytes === "boolean")
        this._mod = modFromBytes;
      const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
      if (nByteLength > 2048)
        throw new Error("invalid field: expected ORDER of <= 2048 bytes");
      this.ORDER = ORDER;
      this.BITS = nBitLength;
      this.BYTES = nByteLength;
      Object.freeze(this);
    }
    create(num) {
      return mod(num, this.ORDER);
    }
    isValid(num) {
      if (typeof num !== "bigint")
        throw new TypeError("invalid field element: expected bigint, got " + typeof num);
      return _0n2 <= num && num < this.ORDER;
    }
    is0(num) {
      return num === _0n2;
    }
    // is valid and invertible
    isValidNot0(num) {
      return !this.is0(num) && this.isValid(num);
    }
    isOdd(num) {
      return (num & _1n2) === _1n2;
    }
    neg(num) {
      return mod(-num, this.ORDER);
    }
    eql(lhs, rhs) {
      return lhs === rhs;
    }
    sqr(num) {
      return mod(num * num, this.ORDER);
    }
    add(lhs, rhs) {
      return mod(lhs + rhs, this.ORDER);
    }
    sub(lhs, rhs) {
      return mod(lhs - rhs, this.ORDER);
    }
    mul(lhs, rhs) {
      return mod(lhs * rhs, this.ORDER);
    }
    pow(num, power) {
      return pow(num, power, this.ORDER);
    }
    div(lhs, rhs) {
      return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
    }
    // Same as above, but doesn't normalize
    sqrN(num) {
      return num * num;
    }
    addN(lhs, rhs) {
      return lhs + rhs;
    }
    subN(lhs, rhs) {
      return lhs - rhs;
    }
    mulN(lhs, rhs) {
      return lhs * rhs;
    }
    inv(num) {
      return invert(num, this.ORDER);
    }
    sqrt(num) {
      let sqrt = FIELD_SQRT.get(this);
      if (!sqrt)
        FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
      return sqrt(this, num);
    }
    toBytes(num) {
      return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
    }
    fromBytes(bytes, skipValidation = false) {
      abytes2(bytes);
      abool2(skipValidation, "skipValidation");
      const { _lengths: allowedLengths, BYTES, isLE, ORDER, _mod: modFromBytes } = this;
      if (allowedLengths) {
        if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
          throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
        }
        const padded = new Uint8Array(BYTES);
        padded.set(bytes, isLE ? 0 : padded.length - bytes.length);
        bytes = padded;
      }
      if (bytes.length !== BYTES)
        throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
      let scalar = isLE ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
      if (modFromBytes)
        scalar = mod(scalar, ORDER);
      if (!skipValidation) {
        if (!this.isValid(scalar))
          throw new Error("invalid field element: outside of range 0..ORDER");
      }
      return scalar;
    }
    // TODO: we don't need it here, move out to separate fn
    invertBatch(lst) {
      return FpInvertBatch(this, lst, true);
    }
    // We can't move this out because Fp6, Fp12 implement it
    // and it's unclear what to return in there.
    cmov(a, b, condition) {
      abool2(condition, "condition");
      return condition ? b : a;
    }
  };
  function Field(ORDER, opts = {}) {
    Object.freeze(_Field.prototype);
    return new _Field(ORDER, opts);
  }
  function getFieldBytesLength(fieldOrder) {
    if (typeof fieldOrder !== "bigint")
      throw new Error("field order must be bigint");
    if (fieldOrder <= _1n2)
      throw new Error("field order must be greater than 1");
    const bitLength = bitLen(fieldOrder - _1n2);
    return Math.ceil(bitLength / 8);
  }
  function getMinHashLength(fieldOrder) {
    const length = getFieldBytesLength(fieldOrder);
    return length + Math.ceil(length / 2);
  }
  function mapHashToField(key, fieldOrder, isLE = false) {
    abytes2(key);
    abool2(isLE, "isLE");
    const len = key.length;
    const fieldLen = getFieldBytesLength(fieldOrder);
    const minLen = Math.max(getMinHashLength(fieldOrder), 16);
    if (len < minLen || len > 1024)
      throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
    const num = isLE ? bytesToNumberLE(key) : bytesToNumberBE(key);
    const reduced = mod(num, fieldOrder - _1n2) + _1n2;
    return isLE ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
  }

  // node_modules/@noble/curves/abstract/curve.js
  var _0n3 = /* @__PURE__ */ BigInt(0);
  var _1n3 = /* @__PURE__ */ BigInt(1);
  var _4n2 = /* @__PURE__ */ BigInt(4);
  var BLIND_BYTES = 16;
  var BLIND_BITS = 128;
  var FW_WINDOW = 5;
  var TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
  function validatePointCons(Point) {
    const pc = Point;
    if (typeof pc !== "function")
      throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
    afunction(pc.fromAffine, "Point.fromAffine");
    afunction(pc.fromBytes, "Point.fromBytes");
    afunction(pc.fromHex, "Point.fromHex");
    aobject(pc.BASE, "Point.BASE");
    aobject(pc.ZERO, "Point.ZERO");
    validateField(pc.Fp);
    validateField(pc.Fn);
  }
  function normalizeZ(c, points) {
    validatePointCons(c);
    validateMSMPoints(points, c);
    const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
    return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
  }
  function validateW(W, bits, min = 1) {
    anumber2(W, "windowSize");
    if (W < min || W > bits)
      throw new RangeError("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
  }
  function validateTableBytes(numPoints, fpBytes) {
    const bytes = numPoints * (4 * fpBytes + 128);
    if (bytes > TABLE_BYTES_MAX)
      throw new RangeError("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
  }
  function probeRandomBytes(randomBytes3, length) {
    if (randomBytes3 === void 0)
      return void 0;
    afunction(randomBytes3, "randomBytes");
    try {
      const probe = randomBytes3(length);
      if (!isBytes2(probe) || probe.length !== length)
        return void 0;
    } catch {
      return void 0;
    }
    return randomBytes3;
  }
  function validateMSMPoints(points, c) {
    aarray(points, "points");
    points.forEach((p, i) => {
      if (!(p instanceof c))
        throw new Error("invalid point at index " + i);
    });
  }
  function validateMSMScalars(scalars, field, maxScalar) {
    if (!Array.isArray(scalars))
      throw new Error("array of scalars expected");
    scalars.forEach((s, i) => {
      const ok = maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar;
      if (!ok)
        throw new Error("invalid scalar at index " + i);
    });
  }
  var pointWindowSizes = /* @__PURE__ */ new WeakMap();
  function getWindowSize(P) {
    return pointWindowSizes.get(P) || 1;
  }
  function oddMultiples(p, size) {
    const dbl = p.double();
    const t = [p];
    for (let j = 1; j < size; j++)
      t.push(t[j - 1].add(dbl));
    return t;
  }
  function wnafDigits(n, W) {
    const size = 2 ** W;
    const half = size / 2;
    const mask = BigInt(size - 1);
    const d = [];
    while (n > _0n3) {
      let w = 0;
      if (n & _1n3) {
        w = Number(n & mask);
        if (w >= half)
          w -= size;
        n -= BigInt(w);
      }
      d.push(w);
      n >>= _1n3;
    }
    return d;
  }
  function signedWindowDigits(n, W, windows) {
    const size = 2 ** W;
    const half = size / 2;
    const mask = BigInt(size - 1);
    const shiftBy = BigInt(W);
    const d = [];
    for (let w = 0; w < windows; w++) {
      let v = Number(n & mask);
      n >>= shiftBy;
      if (v > half) {
        v -= size;
        n += _1n3;
      }
      d.push(v);
    }
    if (n !== _0n3)
      throw new Error("invalid wnaf");
    return d;
  }
  function wnafWalk(zero, tables, digits) {
    let max = 0;
    for (const d of digits)
      max = Math.max(max, d.length);
    let acc = zero;
    for (let bit = max - 1; bit >= 0; bit--) {
      if (bit !== max - 1)
        acc = acc.double();
      for (let i = 0; i < digits.length; i++) {
        const w = digits[i][bit];
        if (w) {
          const item = tables[i][Math.abs(w) - 1 >> 1];
          acc = acc.add(w < 0 ? item.negate() : item);
        }
      }
    }
    return acc;
  }
  var ScalarMultiplier = class {
    // Parametrized with a given Point class (not individual point)
    constructor(Point, randomBytes3) {
      __publicField(this, "Point");
      __publicField(this, "BASE");
      __publicField(this, "ZERO");
      __publicField(this, "randomBytes");
      __publicField(this, "wnafPrecomputes", /* @__PURE__ */ new WeakMap());
      __publicField(this, "baseCanBeBlinded");
      __publicField(this, "bits");
      validatePointCons(Point);
      this.randomBytes = probeRandomBytes(randomBytes3, BLIND_BYTES);
      this.Point = Point;
      this.BASE = Point.BASE;
      this.ZERO = Point.ZERO;
      this.bits = Point.Fn.BITS;
    }
    /**
     * Creates a signed fixed-window wNAF precomputation table: for every window w, the
     * multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
     * so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
     * window absorbs the final carry of signed-digit recoding.
     * For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
     * @param point - Point instance
     * @param W - window size
     * @param bits - scalar bitlength the table must cover
     */
    buildWnafTable(point, W, bits) {
      const windows = Math.ceil(bits / W) + 1;
      const half = 2 ** (W - 1);
      const comp = [];
      let base = point;
      for (let w = 0; w < windows; w++) {
        let acc = base;
        for (let i = 0; i < half; i++) {
          comp.push(acc);
          acc = acc.add(base);
        }
        base = comp[comp.length - 1].double();
      }
      return { W, bits, windows, comp };
    }
    /**
     * Implements ec multiplication using precomputed signed fixed-window wNAF tables.
     * Constant-time: fixed window count with one table addition per window — zero digits feed
     * the fake accumulator — and no doublings; the lookup scans the whole window slice.
     * Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
     * {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
     * signedWindowDigits throws if `n` exceeds the table.
     * @returns real and fake (for const-time) points
     */
    wnafCachedCT(precomputes, n) {
      const { W, windows, comp } = precomputes;
      const half = 2 ** (W - 1);
      const digits = signedWindowDigits(n, W, windows);
      let p = this.ZERO;
      let f = this.BASE;
      for (let w = 0; w < windows; w++) {
        const digit = digits[w];
        const start = w * half;
        const idx = Math.abs(digit) - 1;
        let sel = comp[start];
        for (let i = 1; i < half; i++)
          sel = i === idx ? comp[start + i] : sel;
        const neg = sel.negate();
        if (digit === 0)
          f = f.add(comp[start]);
        else
          p = p.add(digit < 0 ? neg : sel);
      }
      return { p, f };
    }
    // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
    // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
    // incompatible `transform(...)` layouts and expect a separate cache entry.
    getWnafPrecomputes(W, point, bits, transform) {
      let entries = this.wnafPrecomputes.get(point);
      let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
      if (!comp) {
        comp = this.buildWnafTable(point, W, bits);
        if (typeof transform === "function")
          comp = { ...comp, comp: transform(comp.comp) };
        if (!entries) {
          entries = [];
          this.wnafPrecomputes.set(point, entries);
        }
        entries.push(comp);
      }
      return comp;
    }
    assertPoint(point) {
      if (!(point instanceof this.Point))
        throw new TypeError('"point" expected Point instance, got type=' + typeof point);
    }
    // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
    // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
    // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
    validateMulInput(point, scalar) {
      this.assertPoint(point);
      if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
        throw new Error("invalid scalar");
    }
    // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
    // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
    // multiply. `n` must be < 2^bits.
    runCT(point, n, bits, transform) {
      const W = getWindowSize(point);
      if (W === 1)
        return this.fixedWindowCT(point, n, bits);
      return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
    }
    mulCT(point, scalar, transform) {
      this.validateMulInput(point, scalar);
      return this.runCT(point, scalar, this.bits, transform);
    }
    mulCTBlinded(point, scalar, transform) {
      this.validateMulInput(point, scalar);
      if (this.randomBytes === void 0)
        throw new Error("randomBytes is required for scalar blinding");
      const bits = this.Point.Fn.BITS + BLIND_BITS;
      const blind = this.randomBytes(BLIND_BYTES);
      if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
        throw new Error("randomBytes returned invalid byte array");
      blind[0] = blind[0] & 63 | 128;
      const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
      return this.runCT(point, n, bits, transform);
    }
    /**
     * Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
     * A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
     * far cheaper to build for a single use. The point-operation sequence is independent of `n`:
     * build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
     * every table entry, and one addition (adds the identity when the window digit is 0 — never
     * skipped).
     *
     * `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
     * add), which holds for the Weierstrass/Edwards point types used here. The table is left in
     * projective form (no normalizeZ): normalizing this small a table costs more than the
     * mixed-add savings it would buy for a single multiply.
     * @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
     * (this path needs no fake accumulator — its op-count is already scalar-independent).
     */
    fixedWindowCT(point, n, bits) {
      const W = FW_WINDOW;
      const size = 1 << W;
      const mask = bitMask(W);
      const table = new Array(size);
      table[0] = this.ZERO;
      for (let i = 1; i < size; i++)
        table[i] = table[i - 1].add(point);
      const windows = Math.ceil(bits / W);
      let acc = this.ZERO;
      for (let window = windows - 1; window >= 0; window--) {
        if (window !== windows - 1)
          for (let d = 0; d < W; d++)
            acc = acc.double();
        const digit = Number(n >> BigInt(window * W) & mask);
        let sel = table[0];
        for (let i = 1; i < size; i++)
          sel = i === digit ? table[i] : sel;
        acc = acc.add(sel);
      }
      return { p: acc, f: acc };
    }
    shouldBlind(point, cofactor) {
      if (this.randomBytes === void 0)
        return false;
      if (cofactor === _1n3)
        return true;
      if (point !== this.BASE)
        return false;
      if (this.baseCanBeBlinded === void 0)
        this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
      return this.baseCanBeBlinded;
    }
    mulSecret(point, scalar, cofactor, transform) {
      return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
    }
    mulUnsafe(point, scalar, transform) {
      this.assertPoint(point);
      if (!isPosBig(scalar))
        throw new Error("invalid scalar");
      const W = getWindowSize(point);
      if (W === 1 || scalar >= this.Point.Fn.ORDER)
        return mulAddUnsafe(this.Point, [point], [scalar], true);
      const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
      return this.wnafCachedCT(precomputes, scalar).p;
    }
    // Remembers the window size used for precomputed wNAF multiplication of the given point
    // and drops any previously built tables. Usually only the base point is precomputed.
    // W=1 resets the point to the un-precomputed (table-less) paths.
    // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
    setWindowSize(point, W) {
      this.assertPoint(point);
      validateW(W, this.bits);
      const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
      validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
      pointWindowSizes.set(point, W);
      this.wnafPrecomputes.delete(point);
    }
    // True when a window size is set: tables themselves are built lazily on first multiply.
    hasWindowSize(point) {
      return getWindowSize(point) !== 1;
    }
  };
  function mulAddUnsafe(c, points, scalars, allowOversized = false) {
    validatePointCons(c);
    validateMSMPoints(points, c);
    abool2(allowOversized, "allowOversized");
    validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n2 : void 0);
    if (points.length !== scalars.length)
      throw new Error("arrays of points and scalars must have equal length");
    const tables = points.map((p) => oddMultiples(p, 4));
    const digits = scalars.map((n) => wnafDigits(n, 4));
    return wnafWalk(c.ZERO, tables, digits);
  }
  function createField(order, field, isLE) {
    if (field) {
      if (field.ORDER !== order)
        throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
      validateField(field);
      return field;
    } else {
      return Field(order, { isLE });
    }
  }
  function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
    if (type !== "weierstrass" && type !== "edwards")
      throw new Error('expected curve type "weierstrass" or "edwards"');
    if (FpFnLE === void 0)
      FpFnLE = type === "edwards";
    if (!CURVE || typeof CURVE !== "object")
      throw new Error(`expected valid ${type} CURVE object`);
    validateObject(curveOpts);
    const _b = type === "weierstrass" ? "b" : "d";
    const own = {};
    for (const p of ["p", "n", "h", "Gx", "Gy", "a", _b]) {
      const val = _getOwnOption(CURVE, p);
      if (val !== void 0)
        own[p] = val;
    }
    for (const p of ["p", "n", "h"]) {
      const val = own[p];
      if (!(isPosBig(val) && val !== _0n3))
        throw new Error(`CURVE.${p} must be positive bigint`);
    }
    const Fp = createField(own.p, _getOwnOption(curveOpts, "Fp"), FpFnLE);
    const Fn = createField(own.n, _getOwnOption(curveOpts, "Fn"), FpFnLE);
    for (const p of ["Gx", "Gy", "a", _b]) {
      if (!Fp.isValid(own[p]))
        throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
    }
    CURVE = Object.freeze({ ...CURVE, ...own });
    return { CURVE, Fp, Fn };
  }
  function createKeygen(randomSecretKey, getPublicKey) {
    return function keygen(seed) {
      const secretKey = randomSecretKey(seed);
      return { secretKey, publicKey: getPublicKey(secretKey) };
    };
  }

  // node_modules/@noble/hashes/hmac.js
  var _HMAC = class {
    constructor(hash, key) {
      __publicField(this, "oHash");
      __publicField(this, "iHash");
      __publicField(this, "blockLen");
      __publicField(this, "outputLen");
      __publicField(this, "canXOF", false);
      __publicField(this, "finished", false);
      __publicField(this, "destroyed", false);
      ahash(hash);
      abytes(key, void 0, "key");
      this.iHash = hash.create();
      if (typeof this.iHash.update !== "function")
        throw new Error("expected Hash instance");
      this.blockLen = this.iHash.blockLen;
      this.outputLen = this.iHash.outputLen;
      const blockLen = this.blockLen;
      const pad = new Uint8Array(blockLen);
      let hashedKey;
      let oHash;
      try {
        if (key.length > blockLen) {
          const keyHash = hash.create();
          try {
            hashedKey = new Uint8Array(_checkOutputLength(keyHash.outputLen));
            keyHash.update(key).digestInto(hashedKey);
          } finally {
            keyHash.destroy();
          }
        }
        pad.set(hashedKey ?? key);
        for (let i = 0; i < pad.length; i++)
          pad[i] ^= 54;
        this.iHash.update(pad);
        this.oHash = oHash = hash.create();
        for (let i = 0; i < pad.length; i++)
          pad[i] ^= 54 ^ 92;
        oHash.update(pad);
      } catch (error) {
        this.iHash.destroy();
        oHash?.destroy();
        throw error;
      } finally {
        clean(pad);
        if (hashedKey)
          clean(hashedKey);
      }
    }
    update(buf) {
      aexists(this);
      this.iHash.update(buf);
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const buf = out.subarray(0, this.outputLen);
      this.iHash.digestInto(buf);
      this.oHash.update(buf);
      this.oHash.digestInto(buf);
      this.destroy();
    }
    digest() {
      aexists(this);
      return _digestOutput(this);
    }
    _cloneInto(to) {
      const existing = to;
      to || (to = Object.create(Object.getPrototypeOf(this), {}));
      const { oHash, iHash, finished, destroyed, blockLen, outputLen, canXOF } = this;
      to = to;
      to.finished = finished;
      to.destroyed = destroyed;
      to.blockLen = blockLen;
      to.outputLen = outputLen;
      to.canXOF = canXOF;
      to.oHash = oHash._cloneInto(existing?.oHash);
      to.iHash = iHash._cloneInto(existing?.iHash);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
    destroy() {
      this.destroyed = true;
      this.oHash.destroy();
      this.iHash.destroy();
    }
  };
  var hmac = /* @__PURE__ */ (() => {
    const hmac_ = ((hash, key, message) => _hashOnce(new _HMAC(hash, key), message));
    hmac_.create = (hash, key) => new _HMAC(hash, key);
    return hmac_;
  })();

  // node_modules/@noble/curves/abstract/der.js
  var _0n4 = /* @__PURE__ */ BigInt(0);
  var DERErr = class extends Error {
    constructor(m = "") {
      super(m);
    }
  };
  var _DER = {
    // asn.1 DER encoding utils
    Err: DERErr,
    // Basic building block is TLV (Tag-Length-Value)
    _tlv: {
      encode: (tag, data) => {
        const { Err: E } = _DER;
        asafenumber(tag, "tag");
        if (tag < 0 || tag > 255)
          throw new E("tlv.encode: wrong tag");
        astring(data, "data");
        if (data.length & 1)
          throw new E("tlv.encode: unpadded data");
        const dataLen = data.length / 2;
        const len = numberToHexUnpadded(dataLen);
        if (len.length / 2 & 128)
          throw new E("tlv.encode: long form length too big");
        const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
        const t = numberToHexUnpadded(tag);
        return t + lenLen + len + data;
      },
      // v - value, l - left bytes (unparsed)
      decode(tag, data) {
        const { Err: E } = _DER;
        data = abytes2(data, void 0, "DER data");
        let pos = 0;
        if (tag < 0 || tag > 255)
          throw new E("tlv.decode: wrong tag");
        if (data.length < 2 || data[pos++] !== tag)
          throw new E("tlv.decode: wrong tlv");
        const first = data[pos++];
        const isLong = !!(first & 128);
        let length = 0;
        if (!isLong)
          length = first;
        else {
          const lenLen = first & 127;
          if (!lenLen)
            throw new E("tlv.decode(long): indefinite length not supported");
          if (lenLen > 4)
            throw new E("tlv.decode(long): byte length is too big");
          const lengthBytes = data.subarray(pos, pos + lenLen);
          if (lengthBytes.length !== lenLen)
            throw new E("tlv.decode: length bytes not complete");
          if (lengthBytes[0] === 0)
            throw new E("tlv.decode(long): zero leftmost byte");
          for (const b of lengthBytes)
            length = length << 8 | b;
          pos += lenLen;
          if (length < 128)
            throw new E("tlv.decode(long): not minimal encoding");
        }
        const v = data.subarray(pos, pos + length);
        if (v.length !== length)
          throw new E("tlv.decode: wrong value length");
        return { v, l: data.subarray(pos + length) };
      }
    },
    // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
    // since we always use positive integers here. It must always be empty:
    // - add zero byte if exists
    // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
    _int: {
      encode(num) {
        const { Err: E } = _DER;
        abignumber(num);
        if (num < _0n4)
          throw new E("integer: negative integers are not allowed");
        let hex = numberToHexUnpadded(num);
        if (Number.parseInt(hex[0], 16) & 8)
          hex = "00" + hex;
        if (hex.length & 1)
          throw new E("unexpected DER parsing assertion: unpadded hex");
        return hex;
      },
      decode(data) {
        const { Err: E } = _DER;
        if (data.length < 1)
          throw new E("invalid signature integer: empty");
        if (data[0] & 128)
          throw new E("invalid signature integer: negative");
        if (data.length > 1 && data[0] === 0 && !(data[1] & 128))
          throw new E("invalid signature integer: unnecessary leading zero");
        return bytesToNumberBE(data);
      }
    },
    toSig(bytes, maxScalarBytes) {
      const { Err: E, _int: int, _tlv: tlv } = _DER;
      if (maxScalarBytes !== void 0) {
        anumber2(maxScalarBytes, "maxScalarBytes");
        if (maxScalarBytes < 1)
          throw new E("invalid signature: maxScalarBytes must be positive");
      }
      const data = abytes2(bytes, void 0, "signature");
      const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
      if (seqLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
      const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
      if (sLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes))
        throw new E("invalid signature: integer too large");
      return { r: int.decode(rBytes), s: int.decode(sBytes) };
    },
    hexFromSig(sig) {
      const { _tlv: tlv, _int: int } = _DER;
      validateObject(sig, { r: "bigint", s: "bigint" }, {}, "sig");
      const rs = tlv.encode(2, int.encode(sig.r));
      const ss = tlv.encode(2, int.encode(sig.s));
      const seq = rs + ss;
      return tlv.encode(48, seq);
    }
  };
  var DER = /* @__PURE__ */ (() => {
    Object.freeze(_DER._tlv);
    Object.freeze(_DER._int);
    return Object.freeze(_DER);
  })();

  // node_modules/@noble/curves/abstract/weierstrass.js
  var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n2) / den;
  function _splitEndoScalar(k, basis, n) {
    aInRange("scalar", k, _0n5, n);
    const [[a1, b1], [a2, b2]] = basis;
    const c1 = divNearest(b2 * k, n);
    const c2 = divNearest(-b1 * k, n);
    let k1 = k - c1 * a1 - c2 * a2;
    let k2 = -c1 * b1 - c2 * b2;
    const k1neg = k1 < _0n5;
    const k2neg = k2 < _0n5;
    if (k1neg)
      k1 = -k1;
    if (k2neg)
      k2 = -k2;
    const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
    if (k1 < _0n5 || k1 >= MAX_NUM || k2 < _0n5 || k2 >= MAX_NUM) {
      throw new Error("splitScalar (endomorphism): failed for k");
    }
    return { k1neg, k1, k2neg, k2 };
  }
  function validateSigFormat(format) {
    if (typeof format !== "string")
      throw new TypeError("Signature format must be a string, got type=" + typeof format);
    if (!["compact", "recovered", "der"].includes(format))
      throw new RangeError('Signature format must be "compact", "recovered", or "der"');
    return format;
  }
  function validateSigOpts(opts, def) {
    validateObject(opts);
    const optsn = {};
    for (let optName of Object.keys(def)) {
      const value = _getOwnOption(opts, optName);
      optsn[optName] = value === void 0 ? def[optName] : value;
    }
    abool2(optsn.lowS, "lowS");
    abool2(optsn.prehash, "prehash");
    if (optsn.format !== void 0)
      validateSigFormat(optsn.format);
    return optsn;
  }
  var _0n5 = /* @__PURE__ */ BigInt(0);
  var _1n4 = /* @__PURE__ */ BigInt(1);
  var _2n2 = /* @__PURE__ */ BigInt(2);
  var _3n2 = /* @__PURE__ */ BigInt(3);
  var _4n3 = /* @__PURE__ */ BigInt(4);
  function weierstrass(params, extraOpts = {}) {
    const validated = createCurveFields("weierstrass", params, extraOpts);
    const Fp = validated.Fp;
    const Fn = validated.Fn;
    let CURVE = validated.CURVE;
    const { h: cofactor, n: CURVE_ORDER } = CURVE;
    validateObject(extraOpts, {}, {
      allowInfinityPoint: "boolean",
      clearCofactor: "function",
      isTorsionFree: "function",
      fromBytes: "function",
      toBytes: "function",
      endo: "object",
      randomBytes: "function"
    });
    const endoOpts = _getOwnOption(extraOpts, "endo");
    const allowInfinityPoint = _getOwnOption(extraOpts, "allowInfinityPoint");
    const clearCofactor = _getOwnOption(extraOpts, "clearCofactor");
    const isTorsionFree = _getOwnOption(extraOpts, "isTorsionFree");
    const fromBytes = _getOwnOption(extraOpts, "fromBytes");
    const toBytes = _getOwnOption(extraOpts, "toBytes");
    const randomBytes3 = _getOwnOption(extraOpts, "randomBytes") ?? randomBytes2;
    let endo;
    if (endoOpts) {
      const beta = _getOwnOption(endoOpts, "beta");
      const basises = _getOwnOption(endoOpts, "basises");
      if (!Fp.is0(CURVE.a) || typeof beta !== "bigint" || !Array.isArray(basises)) {
        throw new Error('invalid endo: expected "beta": bigint and "basises": array');
      }
      endo = { beta, basises: basises.map((basis) => [...basis]) };
    }
    const lengths = getWLengths(Fp, Fn);
    function assertCompressionIsSupported() {
      if (!Fp.isOdd)
        throw new Error("compression is not supported: Field does not have .isOdd()");
    }
    function pointToBytes(_c, point, isCompressed) {
      if (point.is0()) {
        if (!allowInfinityPoint)
          throw new RangeError("bad point: ZERO");
        return Uint8Array.of(0);
      }
      const { x, y } = point.toAffine();
      const bx = Fp.toBytes(x);
      abool2(isCompressed, "isCompressed");
      if (isCompressed) {
        assertCompressionIsSupported();
        const hasEvenY = !Fp.isOdd(y);
        return concatBytes2(pprefix(hasEvenY), bx);
      } else {
        return concatBytes2(Uint8Array.of(4), bx, Fp.toBytes(y));
      }
    }
    function pointFromBytes(bytes) {
      abytes2(bytes, void 0, "Point");
      const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
      const length = bytes.length;
      const head = bytes[0];
      const tail = bytes.subarray(1);
      if (allowInfinityPoint && length === 1 && head === 0)
        return { x: Fp.ZERO, y: Fp.ZERO };
      if (length === comp && (head === 2 || head === 3)) {
        const x = Fp.fromBytes(tail);
        if (!Fp.isValid(x))
          throw new RangeError("bad point: is not on curve, wrong x");
        const y2 = weierstrassEquation(x);
        let y;
        try {
          y = Fp.sqrt(y2);
        } catch (sqrtError) {
          const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
          throw new RangeError("bad point: is not on curve, sqrt error" + err);
        }
        if (Fp.is0(y))
          throw new RangeError("bad point: y=0");
        assertCompressionIsSupported();
        const evenY = Fp.isOdd(y);
        const evenH = (head & 1) === 1;
        if (evenH !== evenY)
          y = Fp.neg(y);
        return { x, y };
      } else if (length === uncomp && head === 4) {
        const L = Fp.BYTES;
        const x = Fp.fromBytes(tail.subarray(0, L));
        const y = Fp.fromBytes(tail.subarray(L, L * 2));
        if (!isValidXY(x, y))
          throw new RangeError("bad point: is not on curve");
        if (Fp.is0(y))
          throw new RangeError("bad point: y=0");
        return { x, y };
      } else {
        throw new RangeError(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
      }
    }
    const encodePoint = toBytes === void 0 ? pointToBytes : toBytes;
    const decodePoint = fromBytes === void 0 ? pointFromBytes : fromBytes;
    const b3 = Fp.mul(CURVE.b, _3n2);
    const mulA = Fp.is0(CURVE.a) ? (_) => Fp.ZERO : (x) => Fp.mul(CURVE.a, x);
    const isAm3 = Fp.eql(CURVE.a, Fp.neg(Fp.mul(Fp.ONE, _3n2)));
    const B = CURVE.b;
    function weierstrassEquation(x) {
      const x2 = Fp.sqr(x);
      const x3 = Fp.mul(x2, x);
      return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
    }
    function isValidXY(x, y) {
      const left = Fp.sqr(y);
      const right = weierstrassEquation(x);
      return Fp.eql(left, right);
    }
    if (!isValidXY(CURVE.Gx, CURVE.Gy))
      throw new Error("bad curve params: generator point");
    const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n2), _4n3);
    const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
    if (Fp.is0(Fp.add(_4a3, _27b2)))
      throw new Error("bad curve params: a or b");
    function acoord(title, n, banZero = false) {
      if (!Fp.isValid(n) || banZero && Fp.is0(n))
        throw new RangeError(`bad point coordinate ${title}`);
      return typeof n === "object" && n !== null ? Fp.create(n) : n;
    }
    function aprjpoint(other) {
      if (!(other instanceof Point))
        throw new Error("Weierstrass Point expected");
    }
    function splitEndoScalarN(k) {
      if (!endo || !endo.basises)
        throw new Error("no endo");
      return _splitEndoScalar(k, endo.basises, Fn.ORDER);
    }
    function pushWnafPair(points, scalars, p, k) {
      if (!Fn.isValid(k))
        throw new RangeError("invalid scalar: out of range");
      if (endo) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
        const psi = new Point(Fp.mul(p.X, endo.beta), p.Y, p.Z);
        points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
        scalars.push(k1, k2);
      } else {
        points.push(p);
        scalars.push(k);
      }
    }
    const validityCache = /* @__PURE__ */ new WeakSet();
    const _Point = class _Point {
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      constructor(X, Y, Z) {
        __publicField(this, "X");
        __publicField(this, "Y");
        __publicField(this, "Z");
        this.X = acoord("x", X);
        this.Y = acoord("y", Y, true);
        this.Z = acoord("z", Z);
        Object.freeze(this);
      }
      static CURVE() {
        return CURVE;
      }
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      static fromAffine(p) {
        const { x, y } = p || {};
        if (!p || !Fp.isValid(x) || !Fp.isValid(y))
          throw new Error("invalid affine point");
        if (p instanceof _Point)
          throw new Error("projective point not allowed");
        if (Fp.is0(x) && Fp.is0(y))
          return _Point.ZERO;
        return new _Point(x, y, Fp.ONE);
      }
      static fromBytes(bytes) {
        const P = _Point.fromAffine(decodePoint(abytes2(bytes, void 0, "point")));
        P.assertValidity();
        return P;
      }
      static fromHex(hex) {
        return _Point.fromBytes(hexToBytes2(hex));
      }
      get x() {
        return this.toAffine().x;
      }
      get y() {
        return this.toAffine().y;
      }
      /**
       * @param isLazy - true will defer table computation until the first multiplication
       */
      precompute(windowSize = 6, isLazy = true) {
        abool2(isLazy, "isLazy");
        wnaf.setWindowSize(this, windowSize);
        if (!isLazy)
          this.multiply(_3n2);
        return this;
      }
      // TODO: return `this`
      /** A point on curve is valid if it conforms to equation. */
      assertValidity() {
        const p = this;
        if (p.is0()) {
          if (allowInfinityPoint && Fp.is0(p.X) && Fp.is0(p.Z))
            return;
          throw new RangeError("bad point: ZERO");
        }
        if (validityCache.has(p))
          return;
        const { X, Y, Z } = p;
        const Z2 = Fp.sqr(Z);
        const left = Fp.mul(Fp.sqr(Y), Z);
        const X3 = Fp.mul(Fp.sqr(X), X);
        const right = Fp.add(Fp.add(X3, mulA(Fp.mul(X, Z2))), Fp.mul(CURVE.b, Fp.mul(Z2, Z)));
        if (!Fp.eql(left, right))
          throw new RangeError("bad point: equation left != right");
        if (!p.isTorsionFree())
          throw new RangeError("bad point: not in prime-order subgroup");
        validityCache.add(p);
      }
      hasEvenY() {
        const { y } = this.toAffine();
        if (!Fp.isOdd)
          throw new Error("Field doesn't support isOdd");
        return !Fp.isOdd(y);
      }
      /** Compare one point to another. */
      equals(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
        const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
        return U1 && U2;
      }
      /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
      negate() {
        return new _Point(this.X, Fp.neg(this.Y), this.Z);
      }
      // Renes-Costello-Batina exception-free doubling formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 3
      // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
      double() {
        const { X: X1, Y: Y1, Z: Z1 } = this;
        if (isAm3) {
          let t02 = Fp.sqr(X1), t12 = Fp.sqr(Y1), t22 = Fp.sqr(Z1);
          let t32 = Fp.mul(X1, Y1);
          t32 = Fp.addN(t32, t32);
          let Z32 = Fp.mul(X1, Z1);
          Z32 = Fp.addN(Z32, Z32);
          let Y32 = Fp.mul(B, t22);
          Y32 = Fp.subN(Y32, Z32);
          let X32 = Fp.addN(Y32, Y32);
          Y32 = Fp.addN(X32, Y32);
          X32 = Fp.subN(t12, Y32);
          Y32 = Fp.addN(t12, Y32);
          Y32 = Fp.mul(X32, Y32);
          X32 = Fp.mul(X32, t32);
          t32 = Fp.addN(t22, t22);
          t22 = Fp.addN(t22, t32);
          Z32 = Fp.mul(B, Z32);
          Z32 = Fp.subN(Z32, t22);
          Z32 = Fp.subN(Z32, t02);
          t32 = Fp.addN(Z32, Z32);
          Z32 = Fp.addN(Z32, t32);
          t32 = Fp.addN(t02, t02);
          t02 = Fp.addN(t32, t02);
          t02 = Fp.subN(t02, t22);
          t02 = Fp.mul(t02, Z32);
          Y32 = Fp.add(Y32, t02);
          t02 = Fp.mul(Y1, Z1);
          t02 = Fp.addN(t02, t02);
          Z32 = Fp.mul(t02, Z32);
          X32 = Fp.sub(X32, Z32);
          Z32 = Fp.mul(t02, t12);
          Z32 = Fp.add(Z32, Z32);
          Z32 = Fp.add(Z32, Z32);
          return new _Point(X32, Y32, Z32);
        }
        let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
        let t0 = Fp.mul(X1, X1);
        let t1 = Fp.mul(Y1, Y1);
        let t2 = Fp.mul(Z1, Z1);
        let t3 = Fp.mul(X1, Y1);
        t3 = Fp.add(t3, t3);
        Z3 = Fp.mul(X1, Z1);
        Z3 = Fp.add(Z3, Z3);
        X3 = mulA(Z3);
        Y3 = Fp.mul(b3, t2);
        Y3 = Fp.add(X3, Y3);
        X3 = Fp.sub(t1, Y3);
        Y3 = Fp.add(t1, Y3);
        Y3 = Fp.mul(X3, Y3);
        X3 = Fp.mul(t3, X3);
        Z3 = Fp.mul(b3, Z3);
        t2 = mulA(t2);
        t3 = Fp.sub(t0, t2);
        t3 = mulA(t3);
        t3 = Fp.add(t3, Z3);
        Z3 = Fp.add(t0, t0);
        t0 = Fp.add(Z3, t0);
        t0 = Fp.add(t0, t2);
        t0 = Fp.mul(t0, t3);
        Y3 = Fp.add(Y3, t0);
        t2 = Fp.mul(Y1, Z1);
        t2 = Fp.add(t2, t2);
        t0 = Fp.mul(t2, t3);
        X3 = Fp.sub(X3, t0);
        Z3 = Fp.mul(t2, t1);
        Z3 = Fp.add(Z3, Z3);
        Z3 = Fp.add(Z3, Z3);
        return new _Point(X3, Y3, Z3);
      }
      // Renes-Costello-Batina exception-free addition formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 1
      // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
      add(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        if (isAm3) {
          let t02 = Fp.mul(X1, X2), t12 = Fp.mul(Y1, Y2), t22 = Fp.mul(Z1, Z2);
          let t32 = Fp.addN(X1, Y1);
          let t42 = Fp.addN(X2, Y2);
          t32 = Fp.mul(t32, t42);
          t42 = Fp.addN(t02, t12);
          t32 = Fp.subN(t32, t42);
          t42 = Fp.addN(Y1, Z1);
          let X32 = Fp.addN(Y2, Z2);
          t42 = Fp.mul(t42, X32);
          X32 = Fp.addN(t12, t22);
          t42 = Fp.subN(t42, X32);
          X32 = Fp.addN(X1, Z1);
          let Y32 = Fp.addN(X2, Z2);
          X32 = Fp.mul(X32, Y32);
          Y32 = Fp.addN(t02, t22);
          Y32 = Fp.subN(X32, Y32);
          let Z32 = Fp.mul(B, t22);
          X32 = Fp.subN(Y32, Z32);
          Z32 = Fp.addN(X32, X32);
          X32 = Fp.addN(X32, Z32);
          Z32 = Fp.subN(t12, X32);
          X32 = Fp.addN(t12, X32);
          Y32 = Fp.mul(B, Y32);
          t12 = Fp.addN(t22, t22);
          t22 = Fp.addN(t12, t22);
          Y32 = Fp.subN(Y32, t22);
          Y32 = Fp.subN(Y32, t02);
          t12 = Fp.addN(Y32, Y32);
          Y32 = Fp.addN(t12, Y32);
          t12 = Fp.addN(t02, t02);
          t02 = Fp.addN(t12, t02);
          t02 = Fp.subN(t02, t22);
          t12 = Fp.mul(t42, Y32);
          t22 = Fp.mul(t02, Y32);
          Y32 = Fp.mul(X32, Z32);
          Y32 = Fp.add(Y32, t22);
          X32 = Fp.mul(t32, X32);
          X32 = Fp.sub(X32, t12);
          Z32 = Fp.mul(t42, Z32);
          t12 = Fp.mul(t32, t02);
          Z32 = Fp.add(Z32, t12);
          return new _Point(X32, Y32, Z32);
        }
        let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
        let t0 = Fp.mul(X1, X2);
        let t1 = Fp.mul(Y1, Y2);
        let t2 = Fp.mul(Z1, Z2);
        let t3 = Fp.add(X1, Y1);
        let t4 = Fp.add(X2, Y2);
        t3 = Fp.mul(t3, t4);
        t4 = Fp.add(t0, t1);
        t3 = Fp.sub(t3, t4);
        t4 = Fp.add(X1, Z1);
        let t5 = Fp.add(X2, Z2);
        t4 = Fp.mul(t4, t5);
        t5 = Fp.add(t0, t2);
        t4 = Fp.sub(t4, t5);
        t5 = Fp.add(Y1, Z1);
        X3 = Fp.add(Y2, Z2);
        t5 = Fp.mul(t5, X3);
        X3 = Fp.add(t1, t2);
        t5 = Fp.sub(t5, X3);
        Z3 = mulA(t4);
        X3 = Fp.mul(b3, t2);
        Z3 = Fp.add(X3, Z3);
        X3 = Fp.sub(t1, Z3);
        Z3 = Fp.add(t1, Z3);
        Y3 = Fp.mul(X3, Z3);
        t1 = Fp.add(t0, t0);
        t1 = Fp.add(t1, t0);
        t2 = mulA(t2);
        t4 = Fp.mul(b3, t4);
        t1 = Fp.add(t1, t2);
        t2 = Fp.sub(t0, t2);
        t2 = mulA(t2);
        t4 = Fp.add(t4, t2);
        t0 = Fp.mul(t1, t4);
        Y3 = Fp.add(Y3, t0);
        t0 = Fp.mul(t5, t4);
        X3 = Fp.mul(t3, X3);
        X3 = Fp.sub(X3, t0);
        t0 = Fp.mul(t3, t1);
        Z3 = Fp.mul(t5, Z3);
        Z3 = Fp.add(Z3, t0);
        return new _Point(X3, Y3, Z3);
      }
      subtract(other) {
        aprjpoint(other);
        return this.add(other.negate());
      }
      is0() {
        return this.equals(_Point.ZERO);
      }
      /**
       * Constant time multiplication.
       * Uses precomputed tables (signed fixed-window wNAF) when available.
       * Uses scalar blinding and avoids endomorphism splitting in the secret-scalar path.
       * @param scalar - by which the point would be multiplied
       * @returns New point
       */
      multiply(scalar) {
        if (!Fn.isValidNot0(scalar))
          throw new RangeError("invalid scalar: out of range");
        const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
        return normalize([p, f])[0];
      }
      /**
       * Non-constant-time multiplication. Uses width-4 wNAF with GLV endomorphism splitting
       * when available (two half-width scalars sharing one halved doubling chain).
       * It's faster, but should only be used when you don't care about
       * an exposed secret key e.g. sig verification, which works over *public* keys.
       */
      multiplyUnsafe(scalar) {
        const p = this;
        const sc = scalar;
        if (!Fn.isValid(sc))
          throw new RangeError("invalid scalar: out of range");
        if (sc === _0n5 || p.is0())
          return _Point.ZERO;
        if (sc === _1n4)
          return p;
        if (wnaf.hasWindowSize(this))
          return wnaf.mulUnsafe(p, sc, normalize);
        const points = [];
        const scalars = [];
        pushWnafPair(points, scalars, p, sc);
        return mulAddUnsafe(_Point, points, scalars);
      }
      /**
       * Non-constant-time double-scalar multiplication `a⋅this + b⋅other` (Strauss–Shamir).
       * Both walks share one doubling chain via {@link mulAddUnsafe}, and GLV endomorphism
       * (when available) halves the chain again by splitting each scalar into two half-width
       * parts. Used by ECDSA verification and public-key recovery for `R = u1⋅G + u2⋅P`.
       * Only for public scalars.
       */
      mulAddUnsafe(a, other, b) {
        aprjpoint(other);
        const points = [];
        const scalars = [];
        pushWnafPair(points, scalars, this, a);
        pushWnafPair(points, scalars, other, b);
        return mulAddUnsafe(_Point, points, scalars);
      }
      /**
       * Converts Projective point to affine (x, y) coordinates.
       * (X, Y, Z) ∋ (x=X/Z, y=Y/Z).
       * @param invertedZ - Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
       */
      toAffine(invertedZ) {
        const p = this;
        let iz = invertedZ;
        if (iz != null && !Fp.isValid(iz))
          throw new RangeError('"invertedZ" expected valid field element');
        const { X, Y, Z } = p;
        if (Fp.eql(Z, Fp.ONE))
          return { x: X, y: Y };
        const is0 = p.is0();
        if (iz == null)
          iz = is0 ? Fp.ONE : Fp.inv(Z);
        const x = Fp.mul(X, iz);
        const y = Fp.mul(Y, iz);
        const zz = Fp.mul(Z, iz);
        if (is0)
          return { x: Fp.ZERO, y: Fp.ZERO };
        if (!Fp.eql(zz, Fp.ONE))
          throw new Error("invZ was invalid");
        return { x, y };
      }
      /**
       * Checks whether Point is free of torsion elements (is in prime subgroup).
       * Always torsion-free for cofactor=1 curves.
       */
      isTorsionFree() {
        if (cofactor === _1n4)
          return true;
        if (isTorsionFree)
          return isTorsionFree(_Point, this);
        return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
      }
      clearCofactor() {
        if (cofactor === _1n4)
          return this;
        if (clearCofactor)
          return clearCofactor(_Point, this);
        return cofactor < Fn.ORDER ? this.multiplyUnsafe(cofactor) : wnaf.mulUnsafe(this, cofactor, normalize);
      }
      isSmallOrder() {
        if (cofactor === _1n4)
          return this.is0();
        return this.clearCofactor().is0();
      }
      toBytes(isCompressed = true) {
        abool2(isCompressed, "isCompressed");
        this.assertValidity();
        return encodePoint(_Point, this, isCompressed);
      }
      toHex(isCompressed = true) {
        return bytesToHex2(this.toBytes(isCompressed));
      }
      toString() {
        return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
      }
    };
    __publicField(_Point, "BASE", new _Point(CURVE.Gx, CURVE.Gy, Fp.ONE));
    __publicField(_Point, "ZERO", new _Point(Fp.ZERO, Fp.ONE, Fp.ZERO));
    __publicField(_Point, "Fp", Fp);
    __publicField(_Point, "Fn", Fn);
    let Point = _Point;
    const normalize = (points) => normalizeZ(Point, points);
    const wnaf = new ScalarMultiplier(Point, randomBytes3);
    if (wnaf.bits >= 6)
      Point.BASE.precompute(6);
    Object.freeze(Point.prototype);
    Object.freeze(Point);
    return Point;
  }
  function pprefix(hasEvenY) {
    return Uint8Array.of(hasEvenY ? 2 : 3);
  }
  function getWLengths(Fp, Fn) {
    return {
      secretKey: Fn.BYTES,
      publicKey: 1 + Fp.BYTES,
      publicKeyUncompressed: 1 + 2 * Fp.BYTES,
      publicKeyHasPrefix: true,
      // Raw compact `(r || s)` signature width; DER and recovered signatures use
      // different lengths outside this helper.
      signature: 2 * Fn.BYTES
    };
  }
  function ecdh(Point, ecdhOpts = {}) {
    validatePointCons(Point);
    validateObject(ecdhOpts, {}, { randomBytes: "function" });
    const { Fn } = Point;
    const randomBytes_ = _getOwnOption(ecdhOpts, "randomBytes") ?? randomBytes2;
    const lengths = Object.assign(getWLengths(Point.Fp, Fn), {
      seed: Math.max(getMinHashLength(Fn.ORDER), 16)
    });
    function isValidSecretKey(secretKey) {
      try {
        const num = Fn.fromBytes(secretKey);
        return Fn.isValidNot0(num);
      } catch (error) {
        return false;
      }
    }
    function isValidPublicKey(publicKey, isCompressed) {
      const { publicKey: comp, publicKeyUncompressed } = lengths;
      if (isCompressed !== void 0)
        abool2(isCompressed, "isCompressed");
      try {
        const l = publicKey.length;
        if (isCompressed === true && l !== comp)
          return false;
        if (isCompressed === false && l !== publicKeyUncompressed)
          return false;
        return !Point.fromBytes(publicKey).is0();
      } catch (error) {
        return false;
      }
    }
    function randomSecretKey(seed) {
      seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
      return mapHashToField(abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
    }
    function getPublicKey(secretKey, isCompressed = true) {
      return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
    }
    function isProbPub(item) {
      const { secretKey, publicKey, publicKeyUncompressed } = lengths;
      const allowedLengths = Fn._lengths;
      if (!isBytes2(item))
        return void 0;
      const l = abytes2(item, void 0, "key").length;
      const isPub = l === publicKey || l === publicKeyUncompressed;
      const isSec = l === secretKey || !!allowedLengths?.includes(l);
      if (isPub && isSec)
        return void 0;
      return isPub;
    }
    function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
      if (isProbPub(secretKeyA) === true)
        throw new Error("first arg must be private key");
      if (isProbPub(publicKeyB) === false)
        throw new Error("second arg must be public key");
      const s = Fn.fromBytes(secretKeyA);
      const b = Point.fromBytes(publicKeyB);
      if (b.is0())
        throw new Error("invalid public key: point at infinity");
      return b.multiply(s).toBytes(isCompressed);
    }
    const utils = {
      isValidSecretKey,
      isValidPublicKey,
      randomSecretKey
    };
    const keygen = createKeygen(randomSecretKey, getPublicKey);
    Object.freeze(utils);
    Object.freeze(lengths);
    return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
  }
  function ecdsa(Point, hash, ecdsaOpts = {}) {
    validatePointCons(Point);
    const hash_ = hash;
    ahash(hash_);
    validateObject(ecdsaOpts, {}, {
      hmac: "function",
      lowS: "boolean",
      randomBytes: "function",
      bits2int: "function",
      bits2int_modN: "function"
    });
    const opts = /* @__PURE__ */ Object.create(null);
    for (const k of ["hmac", "lowS", "randomBytes", "bits2int", "bits2int_modN"]) {
      const v = _getOwnOption(ecdsaOpts, k);
      if (v !== void 0)
        opts[k] = v;
    }
    const randomBytes3 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
    const hmac2 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
    const { Fp, Fn } = Point;
    const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
    const blindLength = getMinHashLength(CURVE_ORDER);
    const csprng = probeRandomBytes(randomBytes3, blindLength);
    const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
    const defaultSigOpts = {
      prehash: true,
      lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
      format: "compact",
      extraEntropy: false
    };
    const hasLargeRecoveryLifts = CURVE_ORDER * _2n2 + _1n4 < Fp.ORDER;
    function isBiggerThanHalfOrder(number) {
      const HALF = CURVE_ORDER >> _1n4;
      return number > HALF;
    }
    function validateRS(title, num) {
      if (!Fn.isValidNot0(num))
        throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
      return num;
    }
    function assertFieldSignIsSupported() {
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
    }
    function getRecoveryBit(x, y, r) {
      assertFieldSignIsSupported();
      return (x === r ? 0 : 2) | Number(Fp.isOdd(y));
    }
    function assertRecoverableCurve() {
      if (hasLargeRecoveryLifts)
        throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
    }
    function validateSigLength(bytes, format) {
      validateSigFormat(format);
      const size = lengths.signature;
      const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
      return abytes2(bytes, sizer);
    }
    class Signature {
      constructor(r, s, recovery) {
        __publicField(this, "r");
        __publicField(this, "s");
        __publicField(this, "recovery");
        this.r = validateRS("r", r);
        this.s = validateRS("s", s);
        if (recovery != null) {
          assertRecoverableCurve();
          if (![0, 1, 2, 3].includes(recovery))
            throw new Error("invalid recovery id");
          this.recovery = recovery;
        }
        Object.freeze(this);
      }
      static fromBytes(bytes, format = defaultSigOpts.format) {
        validateSigLength(bytes, format);
        let recid;
        if (format === "der") {
          if (bytes.length > 2 * Fn.BYTES + 16)
            throw new DER.Err("invalid signature: DER signature too long");
          const { r: r2, s: s2 } = DER.toSig(abytes2(bytes), Fn.BYTES + 1);
          return new Signature(r2, s2);
        }
        if (format === "recovered") {
          recid = bytes[0];
          format = "compact";
          bytes = bytes.subarray(1);
        }
        const L = lengths.signature / 2;
        const r = bytes.subarray(0, L);
        const s = bytes.subarray(L, L * 2);
        return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
      }
      static fromHex(hex, format) {
        return this.fromBytes(hexToBytes2(hex), format);
      }
      assertRecovery() {
        const { recovery } = this;
        if (recovery == null)
          throw new Error("invalid recovery id: must be present");
        return recovery;
      }
      addRecoveryBit(recovery) {
        return new Signature(this.r, this.s, recovery);
      }
      // Unlike the top-level helper below, this method expects a digest that has
      // already been hashed to the curve's message representative.
      recoverPublicKey(messageHash) {
        const { r, s } = this;
        const recovery = this.assertRecovery();
        const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
        if (!Fp.isValid(radj))
          throw new Error("invalid recovery id: sig.r+curve.n != R.x");
        const x = Fp.toBytes(radj);
        const R = Point.fromBytes(concatBytes2(pprefix((recovery & 1) === 0), x));
        const ir = Fn.inv(radj);
        const h = bits2int_modN(abytes2(messageHash, void 0, "msgHash"));
        const u1 = Fn.create(-h * ir);
        const u2 = Fn.create(s * ir);
        const Q = Point.BASE.mulAddUnsafe(u1, R, u2);
        if (Q.is0())
          throw new Error("invalid recovery: point at infinify");
        Q.assertValidity();
        return Q;
      }
      // Signatures should be low-s, to prevent malleability.
      hasHighS() {
        return isBiggerThanHalfOrder(this.s);
      }
      toBytes(format = defaultSigOpts.format) {
        validateSigFormat(format);
        if (format === "der")
          return hexToBytes2(DER.hexFromSig(this));
        const { r, s } = this;
        const rb = Fn.toBytes(r);
        const sb = Fn.toBytes(s);
        if (format === "recovered") {
          assertRecoverableCurve();
          return concatBytes2(Uint8Array.of(this.assertRecovery()), rb, sb);
        }
        return concatBytes2(rb, sb);
      }
      toHex(format) {
        return bytesToHex2(this.toBytes(format));
      }
    }
    Object.freeze(Signature.prototype);
    Object.freeze(Signature);
    const bits2int = opts.bits2int === void 0 ? function bits2int_def(bytes) {
      if (bytes.length > 8192)
        throw new Error("input is too large");
      const num = bytesToNumberBE(bytes);
      const delta = bytes.length * 8 - fnBits;
      return delta > 0 ? num >> BigInt(delta) : num;
    } : opts.bits2int;
    const bits2int_modN = opts.bits2int_modN === void 0 ? function bits2int_modN_def(bytes) {
      return Fn.create(bits2int(bytes));
    } : opts.bits2int_modN;
    const ORDER_MASK = bitMask(fnBits);
    function int2octets(num) {
      aInRange("num < 2^" + fnBits, num, _0n5, ORDER_MASK);
      return Fn.toBytes(num);
    }
    function validateMsgAndHash(message, prehash) {
      abytes2(message, void 0, "message");
      return prehash ? abytes2(hash_(message), void 0, "prehashed message") : message;
    }
    function prepSig(message, secretKey, opts2) {
      const { lowS, prehash, extraEntropy, format } = validateSigOpts(opts2, defaultSigOpts);
      message = validateMsgAndHash(message, prehash);
      const h1int = bits2int_modN(message);
      const d = Fn.fromBytes(secretKey);
      if (!Fn.isValidNot0(d))
        throw new Error("invalid private key");
      const seedArgs = [int2octets(d), int2octets(h1int)];
      if (extraEntropy !== false) {
        const e = extraEntropy === true ? randomBytes3(lengths.secretKey) : extraEntropy;
        seedArgs.push(abytes2(e, void 0, "extraEntropy"));
      }
      const seed = concatBytes2(...seedArgs);
      const m = h1int;
      function k2sig(kBytes) {
        const k = bits2int(kBytes);
        if (!Fn.isValidNot0(k))
          return;
        const q = Point.BASE.multiply(k).toAffine();
        const r = Fn.create(q.x);
        if (r === _0n5)
          return;
        let s;
        if (csprng !== void 0) {
          const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
          const ibk = Fn.inv(Fn.mul(b, k));
          const bm = Fn.mul(b, m);
          const bd = Fn.mul(b, d);
          s = Fn.create(ibk * Fn.create(bm + bd * r));
        } else {
          const ik = invertCt(k, CURVE_ORDER);
          s = Fn.create(ik * Fn.create(m + r * d));
        }
        if (s === _0n5)
          return;
        let recovery = getRecoveryBit(q.x, q.y, r);
        let normS = s;
        if (lowS && isBiggerThanHalfOrder(s)) {
          normS = Fn.neg(s);
          recovery ^= 1;
        }
        return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
      }
      return { seed, k2sig, format };
    }
    function sign(message, secretKey, opts2 = {}) {
      const { seed, k2sig, format } = prepSig(message, secretKey, opts2);
      const drbg = createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac2);
      const sig = drbg(seed, k2sig);
      return sig.toBytes(format);
    }
    let publicKeyLengths;
    function getPublicKeyLengths() {
      if (publicKeyLengths !== void 0)
        return publicKeyLengths;
      const res = [];
      const encodings = [
        [Point.BASE, true],
        [Point.BASE, false],
        [Point.ZERO, true]
      ];
      for (const [p, isCompressed] of encodings) {
        try {
          const len = p.toBytes(isCompressed).length;
          if (!res.includes(len))
            res.push(len);
        } catch {
        }
      }
      return publicKeyLengths = res;
    }
    function verify(signature, message, publicKey, opts2 = {}) {
      const { lowS, prehash, format } = validateSigOpts(opts2, defaultSigOpts);
      publicKey = abytes2(publicKey, void 0, "publicKey");
      const pubLens = getPublicKeyLengths();
      if (!pubLens.includes(publicKey.length))
        throw new RangeError(`"publicKey" expected Uint8Array of length ${pubLens.join(" or ")}, got length=${publicKey.length}`);
      message = validateMsgAndHash(message, prehash);
      if (!isBytes2(signature)) {
        const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
        throw new TypeError("verify expects Uint8Array signature" + end);
      }
      validateSigLength(signature, format);
      try {
        const sig = Signature.fromBytes(signature, format);
        const P = Point.fromBytes(publicKey);
        if (P.is0())
          return false;
        if (lowS && sig.hasHighS())
          return false;
        const { r, s } = sig;
        const h = bits2int_modN(message);
        const is = Fn.inv(s);
        const u1 = Fn.create(h * is);
        const u2 = Fn.create(r * is);
        const R = Point.BASE.mulAddUnsafe(u1, P, u2);
        if (R.is0())
          return false;
        const q = R.toAffine();
        const v = Fn.create(q.x);
        if (v !== r)
          return false;
        if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r))
          return false;
        return true;
      } catch (e) {
        return false;
      }
    }
    function recoverPublicKey(signature, message, opts2 = {}) {
      const { prehash } = validateSigOpts(opts2, defaultSigOpts);
      message = validateMsgAndHash(message, prehash);
      return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
    }
    return Object.freeze({
      keygen,
      getPublicKey,
      getSharedSecret,
      utils,
      lengths,
      Point,
      sign,
      verify,
      recoverPublicKey,
      Signature,
      hash: hash_
    });
  }

  // node_modules/@noble/curves/nist.js
  var p256_CURVE = /* @__PURE__ */ (() => ({
    p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
    n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
    h: BigInt(1),
    a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
    b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
    Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
    Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
  }))();
  var p256_Point = /* @__PURE__ */ weierstrass(p256_CURVE);
  var p256 = /* @__PURE__ */ ecdsa(p256_Point, sha256);

  // entry.js
  var hexToBytes3 = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));
  var bytesToHex3 = (u) => Array.from(u).map((b) => b.toString(16).padStart(2, "0")).join("");
  function verifyHex(sigHex, hashHex, pubHex) {
    // hashHex هو الهاش جاهز: ممنوع المكتبة تحسبه تاني (prehash) وترفض كل توقيع،
    // و lowS مقفول لأن توقيع ECDSA الصحيح مش لازم يكون low-S
    return p256.verify(hexToBytes3(sigHex), hexToBytes3(hashHex), hexToBytes3(pubHex), { prehash: false, lowS: false });
  }
  function sha256Hex(hex) {
    return bytesToHex3(sha256(hexToBytes3(hex)));
  }
  return __toCommonJS(entry_exports);
})();
/*! Bundled license information:

@noble/curves/utils.js:
@noble/curves/abstract/modular.js:
@noble/curves/abstract/curve.js:
@noble/curves/abstract/der.js:
@noble/curves/abstract/weierstrass.js:
@noble/curves/nist.js:
  (*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) *)
*/




// ---------- اختبار تاريخ التجديد (اللي كان بيحصل: الخلية تتكتب Date فيظهر يوم قبل)
// شيت التجارب، مش شيت الشغل. الاختبار بيرفض يشتغل لو الحدّين اتساووا.
var TEST_SHEET_ID = '1PKeJOh6eql3VKN5UI-dFZ8xh3qQzWgxrKS0J1tJ96OQ';

function testRenewalAnchor() {
  var fails = [];
  function eq(name, got, want) {
    if (String(got) !== String(want)) fails.push(name + ': got ' + got + ' | want ' + want);
  }
  // 1) نص في الخلية
  eq('text anchor', ymdText(nextYearYmd(ymdOf('2026/12/18'))), '2027/12/18');
  // 2) خلية Date زي اللي اتكتبت غلط: منتصف ليل القاهرة = 22:00Z
  eq('date cell', ymdIso(ymdOf(new Date(2027, 11, 18, 0, 0, 0))), '2027-12-18');
  // 3) لحظة متأخرة في القاهرة (23:59) تفضل نفس اليوم
  eq('late night', ymdText(nextYearYmd(ymdOf(new Date(2026, 11, 18, 23, 59, 0)))), '2027/12/18');
  // 4) 29 فبراير
  eq('leap day', ymdText(nextYearYmd(ymdOf('2028/2/29'))), '2029/2/28');
  // 5) الكتابة والقراءة من جدول حقيقي
  if (TEST_SHEET_ID === SPREADSHEET_ID) {
    fails.push('refusing: TEST_SHEET_ID is the live sheet');
  } else {
    var ss = SpreadsheetApp.openById(TEST_SHEET_ID);
    var sh = ss.getSheetByName('اختبار التاريخ') || ss.insertSheet('اختبار التاريخ');
    var want = nextYearYmd(ymdOf('2026/12/18'));
    sh.getRange('A1').setNumberFormat('@');
    sh.getRange('A1').setValue("'" + ymdText(want));
    var back = sh.getRange('A1').getValue();
    eq('stored as text', back instanceof Date, false);
    eq('displayed date', sh.getRange('A1').getDisplayValue(), ymdText(want));
    eq('app reads it back', dateOnly(back), ymdIso(want));
    // ولو اتكتب Date، بيتقرا صح في التطبيق بس بيظهر في الشيت يوم قبل: ده السبب
    if (!spreadsheet().getSpreadsheetTimeZone()) {
      sh.getRange('A2').setNumberFormat('yyyy/M/d');
      sh.getRange('A2').setValue(new Date(want.y, want.m - 1, want.d));
      eq('a Date cell shows a day early (the bug)', sh.getRange('A2').getDisplayValue(), '2027/12/17');
    }
  }
  var msg = fails.length ? ('FAIL ' + fails.length + ': ' + fails.join(' || ')) : 'PASS all renewal-anchor tests';
  Logger.log(msg);
  return msg;
}

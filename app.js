/* رصيد الإجازات — منطق التطبيق
   كل الطلبات تذهب إلى Google Apps Script، وكل نص يظهر للمستخدم يأتي من القاموس أدناه. */

const API_URL = "https://script.google.com/macros/s/AKfycbyEasOtVjqIyjKcMidl5pq6pnkuNAi7_4JTqC8yWjPJw3QJuWxdM6TGnrgBUlKVFUcFww/exec";
// أول نداء بعد سكون طويل بيدفع تمن بدء تشغيل السكربت، والموبايل كان بيستسلم بعد ١٥
// ثانية ويقول «الخادم بطيء». بقى ٣٠ ثانية، ومحاولة تانية تلقائية لنداءات الدخول.
/* وضع العرض (?demo=1): كل الردود بتيجي من demo.js، ومفيش أي طلب للشبكة */
const DEMO_ON = !!(window.ML_DEMO && window.ML_DEMO.on);
const REQUEST_TIMEOUT_MS = 30000;
const AUTH_RETRIES = 1;
// النداءات اللي بتتأثر ببدء التشغيل: الدخول والبصمة. الرفض من السيرفر ما بيتعادش،
// لأن ده رد مش انتظار. التعديلات الإدارية ما بتتعادش عشان ما تتكررش مرتين.
const AUTH_ACTIONS = ["login", "set_password", "wa_begin", "wa_finish", "wa_register_begin", "wa_register_finish", "admin_list", "admin_wa_begin", "admin_wa_finish", "admin_wa_register_begin", "admin_wa_register_finish"];

/* --------------------------------------------------------------- أرقام وصيغ الجمع */
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
function fmtNum(value) {
  const raw = String(value == null ? "" : value);
  if (state.lang !== "ar") return raw;
  return raw.replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}
function arPlural(n, forms) {
  const v = Math.abs(Number(n));
  if (!isFinite(v)) return forms.many;
  if (v === 0) return forms.zero;
  if (v === 1) return forms.one;
  if (v === 2) return forms.two;
  if (v >= 3 && v <= 10) return forms.few;
  return forms.many;
}
function fmtDate(value) {
  const raw = String(value == null ? "" : value).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}/${Number(m[2])}/${Number(m[3])}` : raw;
}
const DAY_FORMS = { zero: "يوم", one: "يوم", two: "يومان", few: "أيام", many: "يومًا" };
function days(n) {
  const v = Math.abs(Number(n));
  if (state.lang === "ar") {
    if (v === 1) return "يوم";
    if (v === 2) return "يومان";
  }
  return `${fmtNum(n)} ${arPlural(n, DAY_FORMS)}`;
}

/* --------------------------------------------------------------- الترجمة */
const I18N = {
  ar: {
    org: "الإدارة العامة للإعلام والعلاقات العامة وخدمة المواطنين",
    orgShort: "الإدارة العامة للإعلام والعلاقات العامة",
    orgTiny: "الإعلام والعلاقات العامة",
    orgSub: "الشركة المصرية لإدارة وتشغيل مترو الأنفاق",
    eyebrow: "نظام الاستعلام الذاتي",
    appName: "رصيد الإجازات",
    loginTitle: "تسجيل الدخول",
    identifierLabel: "رقم البصمة أو رقم التليفون",
    identifierHint: "اكتب رقم البصمة، أو رقم التليفون اللي سجلته أول مرة.",
    mobileLabel: "رقم التليفون",
    mobileHint: "رقمك اللي هيتسجل معاك، وتقدر تدخل بيه بعد كده.",
    passwordLabel: "الرقم السري",
    passwordHint: "الرقم السري بتاعك.",
    createPassLabel: "إنشاء رقم سري",
    createPassHint: "٤ خانات على الأقل، حروف أو أرقام. احتفظ بيه، فهو مفتاحك في كل مرة.",
    identifierHintFirst: "رقم بصمتك زي ما هو مكتوب.",
    firstEntryNote: (name) => (name ? `أهلاً ${name}. دي أول مرة تدخل: اختار رقم سري، واكتب رقم تليفونك، وبعد كده تدخل بالبصمة أو بالتليفون.` : "دي أول مرة تدخل: اختار رقم سري، واكتب رقم تليفونك، وبعد كده تدخل بالبصمة أو بالتليفون."),
    savePassBtn: "حفظ الرقم السري والدخول",
    bioLoginBtn: "الدخول ببصمة الموبايل",
    bioHint: "بصمة صباعك على الموبايل، مش رقم البصمة اللي في الشيت.",
    bioOfferTitle: "تفعّل بصمة الموبايل؟",
    bioOfferBody: "هتدخل بعد كده ببصمة صباعك على الموبايل، من غير ما تكتب رقمك السري. تقدر تلغيها في أي وقت.",
    bioEnrollBtn: "تفعيل",
    bioLaterBtn: "مش دلوقتي",
    bioDone: "تم تفعيل بصمة الموبايل. من المرة الجاية ادخل بصباعك.",
    bioFailed: "بصمة الموبايل ما اتعرفتش. جرّب تاني، أو ادخل برقمك السري.",
    bioNone: "مفيش بصمة مسجلة على الموبايل ده. ادخل برقمك السري الأول، وبعدها فعّلها.",
    errUnknownCred: "البصمة دي مش متسجلة للموظفين، جرب بصمة تانية.",
    bioCancelled: "بصمة الموبايل ما اتعرفتش. جرّب تاني، أو ادخل برقمك السري.",
    refreshing: "بيتحدّث…",
    bioUnsupported: "الموبايل ده مايدعمش بصمة الموبايل. ادخل برقمك السري.",
    bioEnrollFailed: "ما قدرناش نفعّل البصمة. جرّب تاني بعدين.",
    errSession: "انتهت الجلسة. سجّل دخول تاني.",
    bioFixBtn: "مسح بصمة الموبايل",
    bioStateOn: "بصمة الموبايل: مفعّلة",
    bioStateOff: "بصمة الموبايل: مش مفعّلة",
    okBioCleared: (name) => `اتمسحت بصمة الموبايل بتاعة ${name}. هيسجلها من جديد من موبايله.`,
    loginBtn: "دخول",
    adminLink: "دخول مسؤول النظام",
    newPassLabel: "الرقم السري",
    newPassHint: "٤ خانات على الأقل، حروف أو أرقام. احتفظ به، فهو مفتاحك في كل مرة.",
    confirmPassLabel: "تأكيد الرقم السري",
    cancel: "إلغاء",
    back: "رجوع",
    detailsTitle: "بيانات الحساب",
    adminLoginTitle: "دخول مسؤول النظام",
    adminPassLabel: "كود المسؤول",
    adminBioHint: "بصمة الموبايل بتاعة المسؤول، والكود لسه شغال زي ما هو.",
    admBioNone: "مفيش بصمة مسجلة لمسؤول على الموبايل ده. ادخل بالكود الأول، وبعدها فعّلها.",
    admBioFailed: "بصمة الموبايل ما اتعرفتش. جرّب تاني، أو ادخل بالكود.",
    admBioOfferBody: "هتدخل بعد كده للوحة ببصمة صباعك على الموبايل. الكود بيفضل شغال زي ما هو.",
    admBioClearBtn: "مسح بصمة الموبايل",
    okAdmBioCleared: (name) => `اتمسحت بصمة الموبايل بتاعة ${name}.`,
    errAdminLocked: "اللوحة مقفولة بعد ٣ محاولات غلط. استنى ربع ساعة وجرّب تاني.",
    adminLoginBtn: "دخول لوحة التحكم",
    adminTitle: "لوحة التحكم",
    searchLabel: "بحث",
    searchPlaceholder: "ابحث بالاسم أو رقم البصمة أو الموبايل",
    chipAll: "عرض الكل",
    chipRenew: "قرب التجديد (خلال ٣٠ يوم)",
    chipSort: "الأقل رصيداً",
    foot: "الإدارة العامة للإعلام والعلاقات العامة وخدمة المواطنين · نظام الاستعلام الذاتي",
    installText: "ثبّت التطبيق على شاشة هاتفك للوصول السريع.",
    installBtn: "تثبيت",
    entitled: "المستحق",
    used: "المستهلك",
    remaining: "المتبقي",
    day: "يوم",
    days: "يوم",
    takenNote: (n) => `تم الحصول على ${days(n)} إجازة`,
    employeeNo: "رقم البصمة",
    mobile: "الموبايل",
    contract: "نوع التعاقد",
    renewal: "تاريخ التجديد",
    renewalIn: "باقي على التجديد",
    renewalInShort: "تجديد بعد",
    previous: "الرصيد السابق",
    deducted: "أجازة بالخصم",
    notGiven: "غير مذكور",
    renewDue: (n) => (n < 0 ? `متأخر ${days(Math.abs(n))}` : n === 0 ? "التجديد اليوم" : `تجديد بعد ${days(n)}`),
    noMobile: "لا يوجد رقم مسجل",
    whatsapp: "واتساب",
    call: "اتصال",
    changePass: "تغيير الكود",
    block: "حظر",
    unblock: "فك الحظر",
    statusActive: "مفعّل",
    statusNew: "أول دخول",
    statusNoMobile: "بدون موبايل",
    statusBlocked: "محظور",
    errWrong: "الكود السري غير صحيح. راجع الكود وجرّب مرة أخرى، أو اطلب من الإدارة تصفيره.",
    errFirstEntry: "البيانات غير مطابقة. راجع رقم البصمة والموبايل المسجل، أو كلّم الإدارة.",
    errNotFound: "الرقم غير مسجل عند الإدارة. راجع رقم البصمة أو الموبايل، أو كلّم المسؤول.",
    errBlocked: "هذا الحساب موقوف من الاستعلام. كلّم مسؤول الإدارة لإعادة تفعيله.",
    errLocked: "تم قفل الحساب بعد ٣ محاولات غير صحيحة. كلّم المسؤول لفتحه.",
    errWeak: "الكود قصير. اختر ٤ خانات على الأقل.",
    errWeakAdmin: "كود المسؤول لازم ٦ خانات على الأقل.",
    errMismatch: "الكود وتأكيده غير متطابقين. أعد كتابتهما بنفس الصيغة.",
    errAlreadySet: "هذا الحساب له كود بالفعل. سجّل الدخول بالكود الحالي، أو اطلب من الإدارة تصفيره.",
    errEmpty: "اكتب رقم البصمة أو رقم التليفون أولاً.",
    errMobileNeeded: "اكتب رقم تليفونك أول مرة، وهو اللي هتستخدمه في الدخول بعد كده.",
    errMobileTaken: "الرقم ده مسجل لبصمة تانية. لو هو رقمك، كلّم الإدارة تصححه.",
    errMobileBad: "رقم التليفون مش مظبوط. اكتبه أرقام بس، زي 01xxxxxxxxx.",
    mobileFixBtn: "تصحيح التليفون",
    mobileFixLabel: (name) => `رقم تليفون ${name}`,
    mobileFixHint: "اكتب الرقم الصح، أو سِيبه فاضي وامسحه. لو مسحته، الموظف هيسجله من جديد في أول دخول.",
    okMobileChanged: (name) => `اتسجل رقم تليفون جديد لـ ${name}.`,
    okMobileCleared: (name) => `اتمسح رقم تليفون ${name}. هيسجله من جديد في أول دخول.`,
    errNetwork: "تعذّر الوصول للخادم. تأكد من اتصال الإنترنت ثم أعد المحاولة.",
    errSlow: "الخادم بطيء في الرد الآن. انتظر لحظة ثم اضغط دخول مرة أخرى.",
    errServer: "حدث خطأ في الخادم ولم يتم تنفيذ الطلب. جرّب مرة أخرى، وإذا تكرر كلّم المسؤول.",
    errAdminPass: "كود المسؤول غير صحيح.",
    errAdminPassEmpty: "اكتب الكود الأول.",
    errLoad: "تعذّر تحميل قائمة الموظفين. اسحب للتحديث أو أعد المحاولة.",
    okPassChanged: (name) => `تم تحديث كود ${name}.`,
    okPassCleared: (name) => `تم تصفير كود ${name}، وسيُنشئ كوداً جديداً عند دخوله القادم.`,
    okBlocked: (name) => `تم حظر ${name} ومنعه من الاستعلام.`,
    okUnblocked: (name) => `تم فك الحظر عن ${name}.`,
    okSaved: "تم حفظ الكود. أهلاً بك.",
    promptPass: (name, id) => `كود جديد للموظف ${name} (${id})\n\nاكتب الكود ثم موافق لتعيينه فوراً.\nأو اتركه فارغاً واضغط موافق ليجبر الموظف على إنشاء كود جديد عند دخوله القادم.`,
    emptySearch: "لا يوجد من يطابق بحثك.",
    emptySearchHint: "جرّب الاسم أو رقم البصمة أو الموبايل، أو امسح خانة البحث.",
    emptySheet: "لا يوجد موظفون في الجدول بعد.",
    emptySheetHint: "أضف الموظفين في ورقة Employees داخل جدول جوجل، وسيظهرون هنا.",
    emptyRenew: "لا أحد قريب من التجديد خلال ٣٠ يوماً.",
    emptyRenewHint: "اختر «عرض الكل» لرؤية الجميع.",
    bellTitle: "تنبيهات التجديد",
    bellEmpty: "لا تنبيهات الآن.",
    bellLocked: "حسابات مقفولة",
    renewAutoTitle: "تجديد تلقائي",
    renewAutoToday: "النهارده",
    renewAutoTomorrow: "بكرة",
    renewAutoNote: "الرصيد هيتحوّل لوحده في تاريخ التجديد، من غير أي إجراء منك.",
    stmtBtn: "كشف",
    stmtTitle: "كشف رصيد الإجازات",
    stmtPerson: "الاسم",
    stmtBadgeNo: "رقم البصمة",
    stmtContract: "نوع التعاقد",
    stmtRenewal: "تاريخ التجديد",
    stmtMonth: "الشهر",
    stmtTypesTitle: "أرصدة الأنواع",
    stmtType: "النوع",
    stmtEntitled: "المستحق",
    stmtUsed: "المستهلك",
    stmtRemaining: "المتبقي",
    stmtMovesTitle: "حركات الشهر",
    stmtWhen: "الوقت",
    stmtDays: "الأيام",
    stmtCause: "السبب",
    stmtBy: "بواسطة",
    stmtNote: "البيان",
    stmtNoMoves: "مافيش حركات على الرصيد في الشهر ده.",
    stmtTaken: "المأخوذ في الشهر",
    stmtPrint: "طباعة / PDF",
    stmtClose: "إغلاق",
    stmtPrinted: "طُبع في",
    renewNoticeTitle: "تجديد العقد",
    renewNoticeHi: "مبروك يا",
    renewNoticeAdded: "تم إضافة",
    renewNoticeDate: "بتاريخ",
    renewNoticeBalance: "رصيدك الحالي",
    renewNoticeCarried: (n) => `تم ترحيل ${n} يوم رصيد سابق`,
    renewNoticeCarryTotal: (n) => `مجموع الرصيد السابق أصبح ${n} يوم`,
    renewNoticeOk: "تمام",
    greetHi: "كل سنة وانت طيب يا",
    greetTitle: "مبروك، الرصيد الجديد نزل",
    greetCurrent: (list) => `رصيدك الحالي: ${list}`,
    greetPrevious: (n) => `الرصيد السابق أصبح: ${n} يوم`,
    renewSoonWeek: "فاضل أسبوع على تجديد عقدك",
    renewSoonDays: (n) => `فاضل ${n} أيام على تجديد عقدك`,
    renewSoonTail: (d) => `يوم ${d}. متنساش تروح تجدد.`,
    renewSoonOk: "تمام",
    empPushTitle: "فعّل التنبيهات عشان يوصلك تنبيه التجديد على موبايلك.",
    empPushAllow: "السماح",
    empPushLater: "مش دلوقتي",
    empPushOn: "تم. هتوصلك التنبيهات على الجهاز ده.",
    empPushOff: "التنبيهات مقفولة. تقدر تشغّلها في أي وقت من إعدادات المتصفح ← الإشعارات.",
    empPushApk: "التنبيهات مش بتوصل جوه التطبيق المثبّت. افتح التطبيق من كروم على الموبايل وسجّل التنبيهات من هناك.",
    empPushFail: "معرفناش نسجّل التنبيهات. جرّب تاني بعدين.",
    loading: "جارٍ التحميل…",
    working: "جارٍ التنفيذ…",
    results: (n) => `${fmtNum(n)} ${arPlural(n, { zero: "موظف", one: "موظف", two: "موظفان", few: "موظفين", many: "موظفًا" })}`,
    renewChipNote: (n) => `${n} قرب التجديد`,
    confirmBlock: (name) => `حظر ${name}؟ لن يستطيع الاستعلام حتى تفك الحظر.`,
    welcomePrefix: "مرحباً يا",
    welcomeMorning: "صباح الخير يا",
    welcomeEvening: "مساء الخير يا",
    noticeTitle: "تغيّر رصيدك من آخر زيارة",
    noticeHint: "هذه الأرقام وصلت من الإدارة بعد آخر مرة فتحت فيها التطبيق.",
    noticeClose: "إخفاء التنبيه",
    noticeSound: "تشغيل الصوت",
    roseBy: (n) => `${n >= 3 ? "زادت" : "زاد"} ${deltaDays(n)}`,
    fellBy: (n) => `${n >= 3 ? "نقصت" : "نقص"} ${deltaDays(n)}`,
    fromTo: (a, b) => `من ${a} إلى ${b}`,
    supportTitle: "محتاج مساعدة؟",
    supportText: "لو رقمك مش مطابق، أو محتاج مساعدة في الكود، كلّم المسؤول.",
    supportWa: "تواصل مع المسؤول",
    callLabel: "اتصال",
    statusLocked: "مقفول",
    briefTitle: "نشاط اليوم",
    briefSub: "من دخل التطبيق اليوم، وكم مرة.",
    briefNone: "لا أحد دخل اليوم بعد.",
    briefAbsent: "لم يدخلوا اليوم",
    briefAbsentNone: "الجميع دخل.",
    failTitle: "محاولات دخول فاشلة",
    failNone: "لا محاولات فاشلة.",
    unlockBtn: "فتح الحساب",
    daysAdd: "إضافة أيام",
    daysCut: "خصم أيام",
    daysSet: "ضبط الرصيد",
    deleteBtn: "حذف الموظف",
    confirmDelete: (name) => `سيُنقل ${name} إلى الأرشيف بكل بياناته، ويختفي من القائمة ومن الدخول. يمكن الرجوع إليه من ورقة الأرشيف. متابعة؟`,
    okArchived: (name) => `تم نقل ${name} إلى الأرشيف.`,
    adminsTitle: "المسؤولون",
    adminsNote: "الإضافة والحذف لصاحب النظام فقط. الإيقاف يوقف الدخول ويحفظ السجل.",
    addAdminBtn: "إضافة مسؤول",
    disableAdmin: "إيقاف",
    enableAdmin: "تفعيل",
    removeAdmin: "حذف",
    adminCodeBtn: "تغيير الكود",
    primaryChip: "صاحب النظام",
    inactiveChip: "موقوف",
    promptAddAdmin: "اسم المسؤول الجديد، ثم كود يكتبه هو.",
    promptAdminCode: (name) => `كود جديد للمسؤول ${name}.`,
    promptDays: (type) => `عدد الأيام لـ ${type}: رقم موجب للإضافة، وسالب للخصم.`,
    promptSet: (type) => `الرصيد المتبقي الجديد لـ ${type}.`,
    okDays: (type, cell) => `تم تحديث ${type}: ${cell}`,
    errNotAllowed: "هذا الإجراء لصاحب النظام فقط.",
    errCodeTaken: "هذا الكود مستخدم بالفعل لمسؤول آخر. اختر كوداً مختلفاً.",
    errNameTaken: "يوجد مسؤول بهذا الاسم.",
    errNegative: "الرصيد لا يمكن أن يكون أقل من صفر.",
    okAdminAdded: "تمت إضافة المسؤول.",
    okAdminCode: "تم تغيير كود المسؤول.",
    okAdminDisabled: "تم إيقاف المسؤول.",
    okAdminEnabled: "تم تفعيل المسؤول.",
    okAdminRemoved: "تم حذف المسؤول.",
    errPrimaryLocked: "لا يمكن إيقاف أو حذف صاحب النظام.",
    feedLive: "يتحدث تلقائياً كل ٢٠ ثانية وهو مفتوح.",
    saveBtn: "حفظ",
    codeLabel: (name) => `كود جديد لـ ${name} — ٦ خانات على الأقل`,
    codeHint: "اتركه فارغاً واضغط حفظ ليُنشئ كوداً جديداً عند دخوله القادم.",
    daysLabel: (type, mode) => mode === "set" ? `الرصيد المتبقي لـ ${type}` : `أيام ${type}`,
    daysHint: "موجب للإضافة، سالب للخصم.",
    adminNameLabel: "اسم المسؤول",
    adminCodeLabel: "الكود",
    pushTitle: "تنبيهات الهاتف",
    pushNote: "فعّل التنبيهات على هذا الجهاز ليجيك إشعار عند دخول موظف أو محاولة دخول فاشلة.",
    pushEnable: "تفعيل التنبيهات",
    pushOn: "التنبيهات مفعّلة على هذا الجهاز",
    pushBlocked: "المتصفح رفض الإذن. افتح إعدادات الموقع في المتصفح واسمح بالإشعارات، ثم اضغط تفعيل مرة أخرى.",
    pushUnsupported: "هذا المتصفح لا يدعم التنبيهات.",
    pushErr: "تعذّر تفعيل التنبيهات. جرّب تاني.",
    pushBusy: "جارٍ التفعيل…",
    pushRetry: "إعادة المحاولة",
    pushWaiting: "بنسجّل الجهاز عند OneSignal. أول مرة ممكن تاخد شوية ثواني، استنى.",
    pushNoId: "المتصفح ما رجّعش معرّف الاشتراك، فالتنبيهات مش متفعّلة على الجهاز ده. افتح الصفحة في كروم على الموبايل واضغط تفعيل تاني.",
    pushSaveFail: "الجهاز اشترك، بس التسجيل على السيرفر ما تمّش، فالإشعارات مش هتوصل. اضغط إعادة المحاولة.",
    addAdminHint: "اكتب الاسم والكود الذي سيستخدمه."
  },
  en: {
    org: "General Administration for Information, Public Relations and Citizen Service",
    orgShort: "General Administration for Information & Public Relations",
    orgTiny: "Information & Public Relations",
    orgSub: "The Egyptian Company for Metro Management and Operation",
    eyebrow: "Self-service portal",
    appName: "Leave balance",
    loginTitle: "Sign in",
    identifierLabel: "Fingerprint number or phone number",
    identifierHint: "Enter the fingerprint number, or the phone number you registered on your first entry.",
    mobileLabel: "Phone number",
    mobileHint: "Your number, saved with your account so you can sign in with it later.",
    passwordLabel: "Secret number",
    passwordHint: "Your secret number.",
    createPassLabel: "Create a secret number",
    createPassHint: "At least 4 characters, letters or numbers. Keep it, it is your key every time.",
    identifierHintFirst: "Your fingerprint number, as written.",
    firstEntryNote: (name) => (name ? `Welcome ${name}. This is your first entry: choose a secret number and enter your phone number, then sign in with the fingerprint or the phone.` : "This is your first entry: choose a secret number and enter your phone number, then sign in with the fingerprint or the phone."),
    savePassBtn: "Save the number and sign in",
    bioLoginBtn: "Sign in with the phone's fingerprint",
    bioHint: "The fingerprint on your phone, not the fingerprint number in the sheet.",
    bioOfferTitle: "Turn on fingerprint sign-in?",
    bioOfferBody: "After this you sign in with your phone's fingerprint instead of typing your secret number. You can turn it off at any time.",
    bioEnrollBtn: "Turn on",
    bioLaterBtn: "Not now",
    bioDone: "Fingerprint sign-in is on. Next time, use your finger.",
    bioFailed: "That fingerprint was not recognised. Try again, or sign in with your secret number.",
    bioNone: "There is no fingerprint saved on this phone. Sign in with your secret number first, then turn it on.",
    errUnknownCred: "That fingerprint is not registered to an employee. Try another one.",
    bioCancelled: "That fingerprint was not recognised. Try again, or sign in with your secret number.",
    refreshing: "Refreshing…",
    bioUnsupported: "This phone cannot do fingerprint sign-in. Sign in with your secret number.",
    bioEnrollFailed: "We could not turn it on. Try again later.",
    errSession: "The session ended. Sign in again.",
    bioFixBtn: "Clear the fingerprint",
    bioStateOn: "Phone fingerprint: on",
    bioStateOff: "Phone fingerprint: off",
    okBioCleared: (name) => `${name}'s phone fingerprint was cleared. They will set it up again from their phone.`,
    loginBtn: "Sign in",
    adminLink: "Administrator sign-in",
    newPassLabel: "Secret number",
    newPassHint: "At least 4 characters, letters or numbers. Keep it, it is your key every time.",
    confirmPassLabel: "Confirm the secret number",
    cancel: "Cancel",
    back: "Back",
    detailsTitle: "Account details",
    adminLoginTitle: "Administrator sign-in",
    adminPassLabel: "Administrator code",
    adminBioHint: "The administrator's phone fingerprint. The code still works exactly as before.",
    admBioNone: "No administrator fingerprint is saved on this phone. Sign in with the code first, then turn it on.",
    admBioFailed: "That fingerprint was not recognised. Try again, or sign in with the code.",
    admBioOfferBody: "After this you open the panel with your phone's fingerprint. The code keeps working as it does now.",
    admBioClearBtn: "Clear the fingerprint",
    okAdmBioCleared: (name) => `${name}'s phone fingerprint was cleared.`,
    errAdminLocked: "The panel is locked after 3 wrong attempts. Wait fifteen minutes and try again.",
    adminLoginBtn: "Open the dashboard",
    adminTitle: "Dashboard",
    searchLabel: "Search",
    searchPlaceholder: "Search by name, fingerprint or mobile",
    chipAll: "Show all",
    chipRenew: "Renewing soon (30 days)",
    chipSort: "Lowest balance",
    foot: "General Administration for Information, Public Relations and Citizen Service · Self-service portal",
    installText: "Install the app on your phone for quick access.",
    installBtn: "Install",
    entitled: "Entitled",
    used: "Taken",
    remaining: "Remaining",
    day: "day",
    days: "days",
    takenNote: (n) => `${n} days taken this year`,
    employeeNo: "Fingerprint",
    mobile: "Mobile",
    contract: "Contract",
    renewal: "Renewal date",
    renewalIn: "Renewal in",
    renewalInShort: "Renews in",
    previous: "Previous balance",
    deducted: "Deducted leave",
    notGiven: "Not provided",
    renewDue: (n) => (n < 0 ? `Overdue ${Math.abs(n)} days` : n === 0 ? "Renews today" : `Renews in ${n} days`),
    noMobile: "No number registered",
    whatsapp: "WhatsApp",
    call: "Call",
    changePass: "Change code",
    block: "Block",
    unblock: "Unblock",
    statusActive: "Active",
    statusNew: "First entry",
    statusNoMobile: "No mobile",
    statusBlocked: "Blocked",
    errWrong: "That code is not correct. Check it and try again, or ask the administration to reset it.",
    errFirstEntry: "Those details do not match. Check the fingerprint number and the registered mobile, or speak to the administration.",
    errNotFound: "This number is not registered. Check the fingerprint or mobile number, or ask the administrator.",
    errBlocked: "This account is blocked from viewing balances. Ask the administrator to reactivate it.",
    errLocked: "This account is locked after 3 wrong attempts. Ask the administrator to unlock it.",
    errWeak: "That code is too short. Use at least 4 characters.",
    errWeakAdmin: "The admin code must be at least 6 characters.",
    errMismatch: "The code and its confirmation do not match. Type both again.",
    errAlreadySet: "This account already has a code. Sign in with it, or ask the administration to reset it.",
    errEmpty: "Enter the fingerprint or phone number first.",
    errMobileNeeded: "Enter your phone number. It is saved with your account and used to sign in later.",
    errMobileTaken: "That number is registered to another fingerprint. If it is yours, ask the administration to correct it.",
    errMobileBad: "That phone number does not look right. Use digits only, like 01xxxxxxxxx.",
    mobileFixBtn: "Fix the number",
    mobileFixLabel: (name) => `${name}'s phone number`,
    mobileFixHint: "Type the correct number, or leave it empty to clear it. If you clear it, they will register a new one on their next first entry.",
    okMobileChanged: (name) => `${name}'s phone number was updated.`,
    okMobileCleared: (name) => `${name}'s phone number was cleared. They will register a new one on their next first entry.`,
    errNetwork: "Cannot reach the server. Check your connection and try again.",
    errSlow: "The server is slow right now. Wait a moment and press sign in again.",
    errServer: "The server could not complete the request. Try again, and tell the administrator if it repeats.",
    errAdminPass: "That administrator code is not correct.",
    errAdminPassEmpty: "Type the code first.",
    errLoad: "Could not load the employee list. Try again.",
    okPassChanged: (name) => `${name}'s code was updated.`,
    okPassCleared: (name) => `${name}'s code was cleared. They will create a new one next time.`,
    okBlocked: (name) => `${name} is now blocked.`,
    okUnblocked: (name) => `${name} is no longer blocked.`,
    okSaved: "Code saved. Welcome.",
    promptPass: (name, id) => `New code for ${name} (${id})\n\nType a code and press OK to set it now.\nOr leave it empty and press OK to force a new code on their next sign-in.`,
    emptySearch: "Nobody matches your search.",
    emptySearchHint: "Try the name, the fingerprint or the mobile number, or clear the search.",
    emptySheet: "There are no employees in the sheet yet.",
    emptySheetHint: "Add employees to the Employees sheet in Google Sheets and they will appear here.",
    emptyRenew: "Nobody is renewing within 30 days.",
    emptyRenewHint: "Choose “Show all” to see everyone.",
    bellTitle: "Renewal alerts",
    bellEmpty: "No alerts right now.",
    bellLocked: "Locked accounts",
    renewAutoTitle: "Automatic renewal",
    renewAutoToday: "today",
    renewAutoTomorrow: "tomorrow",
    renewAutoNote: "The balance rolls over on its own on the renewal date, with nothing to press.",
    stmtBtn: "Statement",
    stmtTitle: "Leave balance statement",
    stmtPerson: "Name",
    stmtBadgeNo: "Badge no.",
    stmtContract: "Contract",
    stmtRenewal: "Renewal date",
    stmtMonth: "Month",
    stmtTypesTitle: "Type balances",
    stmtType: "Type",
    stmtEntitled: "Entitled",
    stmtUsed: "Used",
    stmtRemaining: "Remaining",
    stmtMovesTitle: "This month's movements",
    stmtWhen: "When",
    stmtDays: "Days",
    stmtCause: "Cause",
    stmtBy: "By",
    stmtNote: "Note",
    stmtNoMoves: "No balance movements this month.",
    stmtTaken: "Taken this month",
    stmtPrint: "Print / PDF",
    stmtClose: "Close",
    stmtPrinted: "Printed",
    renewNoticeTitle: "Contract renewal",
    renewNoticeHi: "Congratulations",
    renewNoticeAdded: "Added",
    renewNoticeDate: "on",
    renewNoticeBalance: "Your balance now",
    renewNoticeCarried: (n) => `Carried over: ${n} days of previous balance`,
    renewNoticeCarryTotal: (n) => `Previous balance is now: ${n} days`,
    renewNoticeOk: "OK",
    greetHi: "Happy new year",
    greetTitle: "Good news, the new balance is in",
    greetCurrent: (list) => `Your balance now: ${list}`,
    greetPrevious: (n) => `Previous balance is now: ${n} days`,
    renewSoonWeek: "One week left until your contract renewal",
    renewSoonDays: (n) => `${n} days left until your contract renewal`,
    renewSoonTail: (d) => `on ${d}. Do not forget to go and renew.`,
    renewSoonOk: "OK",
    empPushTitle: "Turn on notifications so your renewal reminder reaches your phone.",
    empPushAllow: "Allow",
    empPushLater: "Not now",
    empPushOn: "Done. Notifications will reach this device.",
    empPushOff: "Notifications are off. You can turn them on any time from your browser settings, Notifications.",
    empPushApk: "Notifications do not arrive inside the installed app. Open the app in Chrome on your phone and turn them on there.",
    empPushFail: "We could not register notifications. Try again later.",
    loading: "Loading…",
    working: "Working…",
    results: (n) => `${n} employees`,
    renewChipNote: (n) => `${n} renewing soon`,
    confirmBlock: (name) => `Block ${name}? They will not be able to view balances until you unblock them.`,
    welcomePrefix: "Welcome,",
    welcomeMorning: "Good morning,",
    welcomeEvening: "Good evening,",
    noticeTitle: "Your balance changed since your last visit",
    noticeHint: "These numbers came from the administration after the last time you opened the app.",
    noticeClose: "Dismiss the notice",
    noticeSound: "Play the sound",
    roseBy: (n) => `up ${deltaDays(n)}`,
    fellBy: (n) => `down ${deltaDays(n)}`,
    fromTo: (a, b) => `from ${a} to ${b}`,
    supportTitle: "Need help?",
    supportText: "If a number does not match your records, or you need help with your code, speak to the administrator.",
    supportWa: "Contact the administrator",
    callLabel: "Call",
    statusLocked: "Locked",
    briefTitle: "Today",
    briefSub: "Who signed in today, and how many times.",
    briefNone: "Nobody has signed in today.",
    briefAbsent: "Not signed in today",
    briefAbsentNone: "Everyone signed in.",
    failTitle: "Failed sign-ins",
    failNone: "No failed sign-ins.",
    unlockBtn: "Unlock",
    daysAdd: "Add days",
    daysCut: "Remove days",
    daysSet: "Set balance",
    deleteBtn: "Delete person",
    confirmDelete: (name) => `${name} will be moved to the archive with all their data and removed from the list and from sign-in. You can find them in the archive sheet. Continue?`,
    okArchived: (name) => `${name} was moved to the archive.`,
    adminsTitle: "Administrators",
    adminsNote: "Only the owner can add or remove. Disabling stops sign-in and keeps the record.",
    addAdminBtn: "Add administrator",
    disableAdmin: "Disable",
    enableAdmin: "Enable",
    removeAdmin: "Remove",
    adminCodeBtn: "Change code",
    primaryChip: "Owner",
    inactiveChip: "Disabled",
    promptAddAdmin: "Name of the new administrator, then a code they will use.",
    promptAdminCode: (name) => `New code for ${name}.`,
    promptDays: (type) => `Days for ${type}: a positive number adds, a negative number removes.`,
    promptSet: (type) => `New remaining balance for ${type}.`,
    okDays: (type, cell) => `${type} updated: ${cell}`,
    errNotAllowed: "Only the owner can do this.",
    errCodeTaken: "That code already belongs to another administrator. Choose a different one.",
    errNameTaken: "An administrator with that name already exists.",
    errNegative: "The balance cannot go below zero.",
    okAdminAdded: "Administrator added.",
    okAdminCode: "Administrator code changed.",
    okAdminDisabled: "Administrator disabled.",
    okAdminEnabled: "Administrator enabled.",
    okAdminRemoved: "Administrator removed.",
    errPrimaryLocked: "The owner cannot be disabled or removed.",
    feedLive: "Updates by itself every 20 seconds while this page is open.",
    saveBtn: "Save",
    codeLabel: (name) => `New code for ${name} — at least 6 characters`,
    codeHint: "Leave it empty and save to force a new code on their next sign-in.",
    daysLabel: (type, mode) => mode === "set" ? `Remaining balance for ${type}` : `Days for ${type}`,
    daysHint: "A positive number adds, a negative number removes.",
    adminNameLabel: "Administrator name",
    adminCodeLabel: "Code",
  pushTitle: "Phone alerts",
  pushNote: "Turn on alerts on this device to get a notification when someone signs in or a sign-in fails.",
  pushEnable: "Turn on alerts",
  pushOn: "Alerts are on for this device",
  pushBlocked: "The browser refused permission. Allow notifications for this site in the browser settings, then press turn on again.",
  pushUnsupported: "This browser does not support notifications.",
  pushErr: "Could not turn alerts on. Try again.",
  pushBusy: "Turning on…",
  pushRetry: "Try again",
  pushWaiting: "Registering this device with OneSignal. The first time can take a few seconds, hang on.",
  pushNoId: "The browser never returned a subscription id, so alerts are NOT on for this device. Open the page in Chrome on the phone and press turn on again.",
  pushSaveFail: "The device subscribed, but the server did not save it, so notifications will not arrive. Press try again.",
    addAdminHint: "Type the name and the code they will use."
  }
};

/* --------------------------------------------------------------- الحالة */
Object.assign(I18N.ar, {
  monthTitle: "السجل الشهري",
  monthNote: "كل اللي اتحرك على الأرصدة في الشهر ده، من سجل الحركة.",
  monthStarts: "السجل بيبدأ من النهارده. الشهور اللي قبل كده ملهاش حركة مسجّلة.",
  monthPrev: "الشهر السابق",
  monthNext: "الشهر التالي",
  monthPick: "اختار الشهر",
  monthLoading: "بيحمّل…",
  monthEmpty: "مفيش حركة مسجّلة في الشهر ده.",
  monthNoDays: "مفيش أيام",
  monthTaken: "المأخوذ",
  monthSickAdd: "تسجيل مرضى",
  monthSickDays: "أيام مرضي",
  monthNoteHint: "مرضي مش رصيد: بيتسجل ملاحظة على الشخص في الشهر اللي مختاره، ومش بيغيّر أي رصيد.",
  okSickNote: (n, m) => `اتسجلت ملاحظة: مرضي ${n} أيام — ${m}`
});
Object.assign(I18N.en, {
  monthTitle: "Monthly history",
  monthNote: "Every balance movement in this month, from the movement log.",
  monthStarts: "The log starts today. Earlier months have no recorded movements.",
  monthPrev: "Previous month",
  monthNext: "Next month",
  monthPick: "Pick a month",
  monthLoading: "Loading…",
  monthEmpty: "No movements recorded in this month.",
  monthNoDays: "No days",
  monthTaken: "taken",
  monthSickAdd: "Record sick days",
  monthSickDays: "Sick days",
  monthNoteHint: "Sick days are a note on the person, not a balance. They never change a balance.",
  okSickNote: (n, m) => `Note saved: sick ${n} days — ${m}`
});

Object.assign(I18N.ar, {
  backfillTitle: "تسجيل واقعة في شهر فات",
  backfillWarn: "ده سجل لما حصل فعلاً في الشهر ده. مش بيخصم من الرصيد دلوقتي، ومش بيغيّر أي خلية في الجدول.",
  backfillType: "النوع",
  backfillDays: "الأيام",
  backfillNote: "البيان (اختياري)",
  backfillAdd: "سجّل في الشهر",
  backfillDone: (n, ty, m) => `اتسجل في السجل: ${ty} ${n} أيام — ${m}`,
  backfillDup: "الواقعة دي مسجّلة قبل كده بنفس الأيام. لو الأيام مختلفة، سجّل الفرق بس.",
  backfillNotPast: "الشهر الحالي بيتعدل من أزرار الرصيد عند كل شخص، مش من هنا.",
  recordedTag: "سجل سابق",
  currentMonthHint: "الشهر الحالي: أي تعديل على الرصيد بيتم من أزرار ＋ − = عند كل شخص فوق.",
  errBadDays: "اكتب عدد أيام صحيح."
});
Object.assign(I18N.en, {
  backfillTitle: "Record something that already happened",
  backfillWarn: "This is a record of what happened in that month. It does not deduct from any balance now and never changes a sheet cell.",
  backfillType: "Type",
  backfillDays: "Days",
  backfillNote: "What it was for (optional)",
  backfillAdd: "Record in this month",
  backfillDone: (n, ty, m) => `Recorded: ${ty} ${n} days — ${m}`,
  backfillDup: "This entry is already recorded with the same days. If the days differ, record only the difference.",
  backfillNotPast: "The current month is adjusted with the balance buttons on each person, not from here.",
  recordedTag: "recorded",
  currentMonthHint: "Current month: balance changes are made with the + - = buttons on each person above.",
  errBadDays: "Enter a valid number of days."
});

Object.assign(I18N.ar, {
  alreadyApplied: "التعديل ده اتسجل قبل كده. الأرقام تحت محدّثة."
});
Object.assign(I18N.en, {
  alreadyApplied: "This change was already applied. The figures below are up to date."
});

const state = {
  lang: localStorage.getItem("ml_lang") || "ar",
  theme: localStorage.getItem("ml_theme") || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  employee: null,
  employees: [],
  adminEmployees: [],
  filter: "all",
  sortLow: false,
  query: "",
  firstEntry: null,
  // الكود المحفوظ مش بيتبعت لوحده عند الفتح: إعادة إرسال كود قديم كانت بتطلع رسالة
  // "كود غلط" من غير ما الشخص يكتب حاجة. الجلسة بتبدأ من شاشة الدخول دايماً.
  adminCode: "",
  adminToken: "",
  lastCredId: "",
  me: null,
  token: "",
  openPerson: null,
  inflight: false,
  changes: null,
  noticeDismissed: false,
  admins: [],
  isPrimary: false,
  activity: null,
  log: [],
  month: monthKeyOf(new Date()),
  monthData: null,
  rev: "",
  pendingAdj: {},
};
const t = (key, ...args) => {
  const entry = I18N[state.lang][key];
  return typeof entry === "function" ? entry(...args) : (entry !== undefined ? entry : key);
};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normDigits = (s) => String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

/* --------------------------------------------------------------- الثيم واللغة */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  localStorage.setItem("ml_theme", state.theme);
  $("themeIcon").innerHTML = state.theme === "dark"
    ? '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/>'
    : '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>';
}
function applyLang() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  localStorage.setItem("ml_lang", state.lang);
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const entry = I18N[state.lang][key];
    if (typeof entry === "string") el.textContent = entry;
  });
  const search = $("adminSearch");
  if (search) search.placeholder = t("searchPlaceholder");
  if (state.employee) renderEmployee();
  if (state.adminEmployees.length) renderAdmin();
  if (state.firstEntry) setFirstEntryMode(true);
  if (typeof showBioLoginButton === "function") showBioLoginButton();
}

/* --------------------------------------------------------------- الشبكة */
async function apiOnce(payload, timeoutMs) {
  if (DEMO_ON) return window.ML_DEMO.api(payload);
  // اللوحة بعد دخول بالبصمة مابقالهاش كود في الموبايل: بنبعت توكن الجلسة بدل الكود
  // كل نداء إداري لازم ياخد اعتماد الجلسة اللي معانا: التوكن بعد دخول بالبصمة،
  // أو الكود بعد دخول بالكود. قبل كده كان بياخد التوكن بس، فطلبات زي تفعيل بصمة
  // المسؤول كانت بتروح من غير اعتماد وترجع «كود المسؤول غير صحيح»
  if (payload && String(payload.action || "").indexOf("admin_") === 0) {
    if (!payload.adminToken && state.adminToken) payload.adminToken = state.adminToken;
    if (!payload.adminCode && state.adminCode) payload.adminCode = state.adminCode;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(API_URL, { method: "POST", body: JSON.stringify(payload), signal: controller.signal });
    if (!res.ok) throw Object.assign(new Error("http"), { kind: "server" });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { throw Object.assign(new Error("parse"), { kind: "server" }); }
    // أي إجراء إداري يرجّع wrong_admin معناه الكود خلص أو اتغير: نرجّعه لشاشة الدخول
    if (data && data.status === "wrong_admin" && String((payload && payload.action) || "").indexOf("admin_") === 0) {
      adminSessionExpired();
      throw Object.assign(new Error("wrong_admin"), { kind: "wrong_admin" });
    }
    return data;
  } catch (err) {
    if (err.kind) throw err;
    if (err.name === "AbortError") throw Object.assign(new Error("slow"), { kind: "slow" });
    throw Object.assign(new Error("network"), { kind: "network" });
  } finally {
    clearTimeout(timer);
  }
}
/* كل نداءات الدخول والبصمة بتعدّي من هنا: محاولة، ولو ما رجعش رد في الوقت المحدد
   بتعيد نفس الطلب مرة واحدة قبل ما تقول لأي حد إن الخادم بطيء. */
async function api(payload, opts) {
  const action = String((payload && payload.action) || "");
  const auto = AUTH_ACTIONS.indexOf(action) >= 0 ? AUTH_RETRIES : 0;
  const retries = Math.max(0, (opts && opts.retries != null) ? opts.retries : auto);
  const timeoutMs = (opts && opts.timeoutMs) || REQUEST_TIMEOUT_MS;
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try { return await apiOnce(payload, timeoutMs); }
    catch (err) {
      lastErr = err;
      const waiting = err && (err.kind === "slow" || err.kind === "network");
      if (waiting && i < retries) continue;
      throw err;
    }
  }
  throw lastErr || Object.assign(new Error("slow"), { kind: "slow" });
}
const errorText = (err) => {
  if (err && err.kind === "wrong_admin") return t("errAdminPass");
  return err && err.kind === "slow" ? t("errSlow") : err && err.kind === "network" ? t("errNetwork") : t("errServer");
};

/* كود المسؤول محفوظ للجلسة فقط (sessionStorage): الريفرش أو قتل المهمة في أندرويد
   ما يخليش المستخدم يعيد كتابته، وأول ما يتقفل التاب بيروح لوحده. */
function readAdminCode() {
  try { return sessionStorage.getItem("ml_admin_code") || ""; } catch (e) { return ""; }
}
function saveAdminCode(code) {
  try {
    if (code) sessionStorage.setItem("ml_admin_code", code);
    else sessionStorage.removeItem("ml_admin_code");
  } catch (e) {}
}
function adminSessionExpired() {
  saveAdminCode("");
  state.adminCode = "";
  stopFeed();
  state.adminEmployees = []; state.admins = []; state.activity = null; state.log = [];
  state.isPrimary = false; state.openPerson = null;
  alertBox("adminAlert", null);
  showView("viewAdminLogin");
  alertBox("adminLoginAlert", "error", t("errAdminPass"));
}

/* --------------------------------------------------------------- واجهة */
function setText(id, value) { const el = $(id); if (el) el.textContent = value; }
const VIEWS = ["viewLogin", "viewEmployee", "viewAdminLogin", "viewAdmin"];
function showView(name) {
  if (name === "viewAdminLogin" && typeof showAdminBioButton === "function") showAdminBioButton();
  if (name === "viewAdminLogin") {
    // رسالة «كود غير صحيح» القديمة مش نتيجة محاولة جديدة: تتشال أول ما الشاشة تتفتح،
    // وإلا تفضل قدامه كأنها رفض جديد وهو لسه ما كتبش حاجة
    alertBox("adminLoginAlert", null);
    const p = $("adminPass"); if (p) p.value = "";
    if (typeof prefetchBio === "function") prefetchBio("admin");
  }
  if (name === "viewLogin" && typeof prefetchBio === "function") prefetchBio("emp");
  if (name === "viewAdmin") {
    if (typeof showAdminBioCard === "function") showAdminBioCard();
    if (typeof renderDiag === "function") renderDiag();
  }
  VIEWS.forEach((v) => $(v).classList.toggle("hidden", v !== name));
  $("btnLogout").classList.toggle("hidden", name === "viewLogin" || name === "viewAdminLogin");
  window.scrollTo({ top: 0, behavior: "smooth" });
  const firstInput = $(name) && $(name).querySelector("input");
  if (firstInput && window.matchMedia("(min-width: 700px)").matches) setTimeout(() => firstInput.focus(), 60);
}
function alertBox(container, kind, message) {
  const box = $(container);
  if (!message) { box.innerHTML = ""; return; }
  const icons = {
    error: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>',
    ok: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
    warn: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3.5 21 20H3z"/><path d="M12 9.5v5M12 17.5h.01"/></svg>',
    info: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>'
  };
  box.innerHTML = `<div class="alert alert-${kind}" role="alert">${icons[kind] || icons.info}<div>${esc(message)}</div></div>`;
}
function setBusy(button, busy, label) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.disabled = true;
    button.innerHTML = `<span class="spin"></span><span>${esc(label || t("working"))}</span>`;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.label || button.textContent;
  }
}
function skeleton(n) {
  return Array.from({ length: n }).map(() => `<div class="skeleton"><div class="sk-line"></div><div class="sk-line short"></div></div>`).join("");
}
function emptyState(title, hint, icon) {
  return `<div class="empty">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">${icon || '<path d="M4 6h16M4 12h16M4 18h10"/>'}</svg>
    <h3>${esc(title)}</h3><p>${esc(hint)}</p></div>`;
}

/* --------------------------------------------------------------- الموظف */
function leaveCard(leave) {
  const remaining = Number(normDigits(leave.remaining));
  const total = Number(normDigits(leave.total));
  const low = !isNaN(remaining) && !isNaN(total) && total > 0 && remaining / total <= 0.25;
  const mid = !isNaN(remaining) && !isNaN(total) && total > 0 && remaining / total <= 0.5 && !low;
  const badge = isNaN(remaining) ? "" : `<span class="leave-badge ${low ? "low" : mid ? "mid" : ""}">${t("remaining")} ${esc(fmtNum(leave.remaining))}</span>`;
  const used = leave.used !== undefined && leave.used !== "" ? leave.used : (isNaN(remaining) || isNaN(total) ? "" : String(total - remaining));
  return `<article class="leave">
    <div class="leave-top"><h3 class="leave-name">${esc(leave.type)}</h3>${badge}</div>
    <div class="figures">
      <div class="figure"><p class="k">${t("entitled")}</p><p class="v num">${esc(leave.total === "" || leave.total === undefined ? "—" : fmtNum(leave.total))}</p></div>
      <div class="figure"><p class="k">${t("used")}</p><p class="v num">${esc(used === "" || used === undefined ? "—" : fmtNum(used))}</p></div>
      <div class="figure is-hero"><p class="k">${t("remaining")}</p><p class="v num">${esc(leave.remaining === "" || leave.remaining === undefined ? "—" : fmtNum(leave.remaining))}</p></div>
    </div>
    ${used !== "" ? `<p class="card-note" style="margin-top:12px">${esc(t("takenNote", used))}</p>` : ""}
  </article>`;
}
function renderEmployee() {
  const emp = state.employee;
  if (!emp) return;
  renderPersonChrome(emp);
  $("lockupTitle").textContent = emp.name;
  $("lockupMeta").innerHTML = `<span>${t("employeeNo")}: <b class="num">${esc(fmtNum(emp.id))}</b></span>` +
    (emp.mobile ? `<span>${t("mobile")}: <b class="num">${esc(fmtNum(emp.mobile))}</b></span>` : "");
  $("leavesList").innerHTML = emp.leaves.map(leaveCard).join("");
  const facts = [];
  // العمالة الدائمة: مفيش قسم تجديد أصلاً، مش صف فاضي ولا شرطة
  if (!isPermanent(emp)) {
    facts.push([t("renewal"), emp.renewalDate ? esc(fmtDate(emp.renewalDate)) : t("notGiven")]);
    if (emp.renewalInDays !== null && emp.renewalInDays !== undefined) facts.push([t("renewalIn"), t("renewDue", emp.renewalInDays)]);
  }
  facts.push([t("previous"), emp.previousBalance === "" ? t("notGiven") : `<span class="num">${esc(fmtNum(emp.previousBalance))}</span>`]);
  facts.push([t("deducted"), emp.deducted === "" ? t("notGiven") : `<span class="num">${esc(fmtNum(emp.deducted))}</span>`]);
  facts.push([t("contract"), emp.contractType || t("notGiven")]);
  facts.push([t("mobile"), emp.mobile ? `<span class="num">${esc(fmtNum(emp.mobile))}</span>` : t("notGiven")]);
  $("employeeFacts").innerHTML = facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("");
}


/* --------------------------------------------------------------- الترحيب والشارة وتنبيه التغيير */
function renderPersonChrome(emp) {
  const first = String(emp.name || "").trim().split(/\s+/)[0] || "";
  const welcome = $("welcomeLine");
  if (welcome) {
    const greet = new Date().getHours() < 12 ? t("welcomeMorning") : t("welcomeEvening");
    welcome.innerHTML = first ? `${esc(greet)} <b class="welcome-name">${esc(first)}</b>` : "";
    welcome.classList.toggle("hidden", !first);
    // الترحيب بقى هو السطر اللي فوق الاسم، فسطر «نظام الاستعلام الذاتي» يستخبى وقتها
    const eyebrow = document.querySelector("#lockup .eyebrow");
    if (eyebrow) eyebrow.classList.toggle("hidden", !!first);
  }
  const role = $("lockupRole");
  if (role) {
    if (emp.title) { role.textContent = emp.title; role.classList.remove("hidden"); }
    else { role.textContent = ""; role.classList.add("hidden"); }
  }
  const badge = $("lockupBadge");
  if (badge) {
    if (emp.badge) { badge.textContent = emp.badge; badge.className = "badge-chip " + badgeClass(emp.badgeColor); }
    else { badge.textContent = ""; badge.className = "badge-chip hidden"; }
  }
  renderNotice();
}
/* مقدار التغيّر: العربية لا تقول «٢ يومان»، فنكتب الصيغة كما تُقال */
function deltaDays(n) {
  const v = Math.abs(Number(n));
  if (state.lang === "en") return `${v} ${v === 1 ? "day" : "days"}`;
  if (v === 1) return "يوم";
  if (v === 2) return "يومان";
  if (v >= 3 && v <= 10) return `${fmtNum(v)} أيام`;
  return `${fmtNum(v)} يومًا`;
}
const FIELD_KEYS = { total: "entitled", used: "used", remaining: "remaining" };
function noticeLines(changes) {
  const lines = [];
  ((changes && changes.leaves) || []).forEach((row) => {
    (row.fields || []).forEach((f) => {
      lines.push({ what: `${row.type} · ${t(FIELD_KEYS[f.field] || "remaining")}`, from: f.from, to: f.to });
    });
  });
  ["previous", "deducted"].forEach((key) => {
    const f = changes && changes[key];
    if (f) lines.push({ what: t(key), from: f.from, to: f.to });
  });
  return lines;
}
function renderNotice() {
  const box = $("changeNotice");
  if (!box) return;
  const lines = state.noticeDismissed ? [] : noticeLines(state.changes);
  if (!lines.length) { box.innerHTML = ""; return; }
  const items = lines.map((line) => {
    const a = Number(normDigits(line.from));
    const b = Number(normDigits(line.to));
    const delta = !isNaN(a) && !isNaN(b) ? b - a : 0;
    const chip = delta === 0 ? "" :
      `<span class="chg-delta ${delta < 0 ? "down" : "up"}">${esc(delta < 0 ? t("fellBy", Math.abs(delta)) : t("roseBy", delta))}</span>`;
    return `<li><span class="chg-what">${esc(line.what)}</span>` +
      `<span class="chg-val num">${esc(t("fromTo", line.from === "" ? "—" : fmtNum(line.from), line.to === "" ? "—" : fmtNum(line.to)))}</span>${chip}</li>`;
  }).join("");
  box.innerHTML = `<div class="notice" role="status">
    <svg class="notice-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
    <div class="notice-body">
      <p class="notice-title">${esc(t("noticeTitle"))}</p>
      <ul class="notice-list">${items}</ul>
      <p class="notice-hint">${esc(t("noticeHint"))}</p>
      <button class="btn btn-ghost btn-sm notice-sound hidden" id="noticeSound" type="button">${esc(t("noticeSound"))}</button>
    </div>
    <button class="notice-close" id="noticeClose" type="button" aria-label="${esc(t("noticeClose"))}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
    </button>
  </div>`;
  $("noticeClose").addEventListener("click", () => { state.noticeDismissed = true; box.innerHTML = ""; });
  const soundBtn = $("noticeSound");
  if (soundBtn) soundBtn.addEventListener("click", () => { if (audio.play()) soundBtn.classList.add("hidden"); });
  if (!audio.play() && soundBtn) soundBtn.classList.remove("hidden");
}

/* الصوت: المتصفح يمنع الصوت قبل لمس الصفحة، فنقول ذلك بدل أن نفشل بصمت */
const audio = {
  ctx: null,
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch (err) { this.ctx = null; }
  },
  play() {
    if (!this.ctx) return false;
    if (this.ctx.state === "suspended") this.ctx.resume();
    if (this.ctx.state !== "running") return false;
    const ctx = this.ctx;
    const start = ctx.currentTime;
    [784, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = start + i * 0.17;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.12, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.5);
    });
    return true;
  }
};

/* --------------------------------------------------------------- الدخول */
/* أول دخول: البصمة بتربط الموبايل بالحساب، والرقم السري بيتعمل هنا */
function setFirstEntryMode(on) {
  const label = $("passwordLabel");
  if (label) {
    label.textContent = t(on ? "createPassLabel" : "passwordLabel");
    label.setAttribute("data-i18n", on ? "createPassLabel" : "passwordLabel");
  }
  const hint = $("passwordHint");
  if (hint) {
    hint.textContent = t(on ? "createPassHint" : "passwordHint");
    hint.setAttribute("data-i18n", on ? "createPassHint" : "passwordHint");
  }
  const idHint = $("identifierHint");
  if (idHint) {
    idHint.textContent = t(on ? "identifierHintFirst" : "identifierHint");
    idHint.setAttribute("data-i18n", on ? "identifierHintFirst" : "identifierHint");
  }
  const btn = $("loginSubmit");
  if (btn) {
    btn.textContent = t(on ? "savePassBtn" : "loginBtn");
    // setBusy بيرجّع النص المحفوظ في dataset.label، فلازم يتحدّث هو كمان
    btn.dataset.label = btn.textContent;
    btn.setAttribute("data-i18n", on ? "savePassBtn" : "loginBtn");
  }
  const note = $("firstEntryNote");
  if (note) note.textContent = on ? t("firstEntryNote", (state.firstEntry && state.firstEntry.name) || "") : "";
  if ($("identifier")) $("identifier").readOnly = !!on;
  $("mobileField").classList.toggle("hidden", !on);
  $("confirmField").classList.toggle("hidden", !on);
  $("loginCancel").classList.toggle("hidden", !on);
  note && note.classList.toggle("hidden", !on);
}
function enterFirstEntry(id, name) {
  showBioLoginButton();
  state.firstEntry = { id: id, name: name || "" };
  $("password").value = "";
  $("confirmPass").value = "";
  $("loginMobile").value = "";
  alertBox("loginAlert", null);
  setFirstEntryMode(true);
  $("password").focus();
}
function exitFirstEntry() {
  state.firstEntry = null;
  $("password").value = "";
  $("confirmPass").value = "";
  $("loginMobile").value = "";
  setFirstEntryMode(false);
}
async function doLogin(e) {
  e.preventDefault();
  audio.unlock();
  alertBox("loginAlert", null);
  const identifier = $("identifier").value.trim();
  const password = $("password").value.trim();
  if (!identifier) { alertBox("loginAlert", "error", t("errEmpty")); $("identifier").focus(); return; }
  const btn = $("loginSubmit");

  if (state.firstEntry) {
    const mobile = $("loginMobile").value.trim();
    const confirm = $("confirmPass").value.trim();
    if (!mobile) { alertBox("loginAlert", "error", t("errMobileNeeded")); $("loginMobile").focus(); return; }
    if (password.length < 4) { alertBox("loginAlert", "error", t("errWeak")); $("password").focus(); return; }
    if (password !== confirm) { alertBox("loginAlert", "error", t("errMismatch")); $("confirmPass").focus(); return; }
    setBusy(btn, true);
    try {
      const data = await api({ action: "set_password", id: state.firstEntry.id, mobile, newPassword: password });
      if (data.status === "ok") {
        exitFirstEntry();
        state.token = data.token || "";
        state.renewNotice = data.renewNotice || null;
        enterEmployee(data.employee, t("okSaved"), data.changes);
        return;
      }
      if (data.status === "mobile_taken") alertBox("loginAlert", "error", t("errMobileTaken"));
      else if (data.status === "bad_mobile") alertBox("loginAlert", "error", t("errMobileBad"));
      else if (data.status === "locked") alertBox("loginAlert", "error", t("errLocked"));
      else if (data.status === "blocked") alertBox("loginAlert", "error", t("errBlocked"));
      else if (data.status === "weak_password") alertBox("loginAlert", "error", t("errWeak"));
      else if (data.status === "already_set") { exitFirstEntry(); alertBox("loginAlert", "error", t("errAlreadySet")); }
      else if (data.status === "busy") alertBox("loginAlert", "error", t("errSlow"));
      else alertBox("loginAlert", "error", t("errFirstEntry"));
    } catch (err) {
      alertBox("loginAlert", "error", errorText(err));
    } finally {
      setBusy(btn, false);
    }
    return;
  }

  setBusy(btn, true);
  try {
    const data = await api({ action: "login", id: identifier, password });
    if (data.status === "ok") { state.token = data.token || ""; state.renewNotice = data.renewNotice || null; enterEmployee(data.employee, null, data.changes); return; }
    if (data.status === "setup_required") { enterFirstEntry(identifier, data.name); return; }
    if (data.status === "locked") alertBox("loginAlert", "error", t("errLocked"));
    else if (data.status === "blocked") alertBox("loginAlert", "error", t("errBlocked"));
    else if (data.status === "not_found") alertBox("loginAlert", "error", t("errNotFound"));
    else if (data.status === "wrong_password") alertBox("loginAlert", "error", password ? t("errWrong") : t("errFirstEntry"));
    else if (data.status === "busy") alertBox("loginAlert", "error", t("errSlow"));
    else alertBox("loginAlert", "error", t("errServer"));
  } catch (err) {
    alertBox("loginAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
  }
}
/* تنبيهات الموظف: طلب واحد بس على الجهاز، وبعد كده مفيش إزعاج.
   الاشتراك بيتخزن على رقم البصمة، ومفيش بث لأي حد تاني. */
function empPushAskedKey(id) { return "ml_push_asked:" + String(id || ""); }
function isApkWebView() {
  const ua = navigator.userAgent || "";
  return /; wv\)/.test(ua) || /InstinctAPK|metro-leaves-apk/i.test(ua);
}

function showEmpPush(emp) {
  if (DEMO_ON) return;
  const host = $("empPushCard");
  if (!host) return;
  host.innerHTML = "";
  if (!emp) return;
  if (isApkWebView()) { host.innerHTML = `<p class="emp-push-note">${esc(t("empPushApk"))}</p>`; return; }
  if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) return;
  if (Notification.permission === "granted") return;
  let asked = "";
  try { asked = localStorage.getItem(empPushAskedKey(emp.id)) || ""; } catch (e) {}
  if (asked) {
    if (Notification.permission === "denied") host.innerHTML = `<p class="emp-push-note">${esc(t("empPushOff"))}</p>`;
    return;
  }
  host.innerHTML = `<div class="emp-push">
    <p class="ep-title">${esc(t("empPushTitle"))}</p>
    <div class="ep-actions">
      <button class="btn btn-sm btn-primary" id="empPushOk" type="button">${esc(t("empPushAllow"))}</button>
      <button class="btn btn-sm btn-ghost" id="empPushLater" type="button">${esc(t("empPushLater"))}</button>
    </div>
  </div>`;
  const markAsked = () => { try { localStorage.setItem(empPushAskedKey(emp.id), "1"); } catch (e) {} };
  const ok = $("empPushOk");
  const later = $("empPushLater");
  if (later) later.addEventListener("click", () => { markAsked(); host.innerHTML = `<p class="emp-push-note">${esc(t("empPushOff"))}</p>`; });
  if (!ok) return;
  ok.addEventListener("click", async () => {
    ok.disabled = true;
    try {
      const os = await oneSignalReady();
      const granted = await os.Notifications.requestPermission();
      if (!granted || Notification.permission !== "granted") {
        markAsked();
        host.innerHTML = `<p class="emp-push-note">${esc(t("empPushOff"))}</p>`;
        return;
      }
      const subId = await waitForPushId(os);
      if (!subId) { host.innerHTML = `<p class="emp-push-note">${esc(t("empPushFail"))}</p>`; return; }
      const data = await api({ action: "emp_push_sub", token: state.token, subId: subId });
      if (!data || data.status !== "ok") { host.innerHTML = `<p class="emp-push-note">${esc(t("empPushFail"))}</p>`; return; }
      markAsked();
      host.innerHTML = `<p class="emp-push-note ok">${esc(t("empPushOn"))}</p>`;
    } catch (err) {
      host.innerHTML = `<p class="emp-push-note">${esc(t("empPushFail"))}</p>`;
    }
  });
}

function showRenewSoon(emp) {
  const host = $("renewSoonCard");
  if (!host) return;
  host.innerHTML = "";
  const d = Number(emp && emp.renewalInDays);
  if (isPermanent(emp)) return;
  if (!isFinite(d) || d < 1 || d > 7) return;
  const id = String(emp.id || "");
  const key = "ml_renewsoon:" + id + ":" + new Date().toISOString().slice(0, 10);
  let seen = "";
  try { seen = localStorage.getItem(key) || ""; } catch (e) {}
  if (seen) return;
  const dayWord = d === 7 ? t("renewSoonWeek") : t("renewSoonDays", fmtNum(d));
  const when = emp.renewalDate ? fmtDate(emp.renewalDate) : "";
  host.innerHTML = `<div class="renew-soon">
    <p class="rs-hi">${esc(dayWord)}</p>
    <p class="rs-tail">${esc(t("renewSoonTail", when))}</p>
    <button class="btn btn-sm" id="rsOk" type="button">${esc(t("renewSoonOk"))}</button>
  </div>`;
  const b = $("rsOk");
  if (b) b.addEventListener("click", () => { try { localStorage.setItem(key, "1"); } catch (e) {} host.innerHTML = ""; });
}

function showRenewNotice(note) {
  const host = $("renewNoticeCard");
  if (!host) return;
  if (!note) { host.innerHTML = ""; return; }
  const ar = state.lang === "ar";
  const dayWord = (v) => ar ? ((Number(v) >= 3 && Number(v) <= 10) ? "أيام" : "يوم") : (Number(v) === 1 ? "day" : "days");
  const line = (v, typeName) => `<p class="rn-val"><b class="num">${esc(fmtNum(v))}</b> ${esc(dayWord(v))} ${esc(typeName || "")}</p>`;
  const addList = Array.isArray(note.add) ? note.add : (note.added != null ? [{ t: "", v: note.added }] : []);
  const remList = Array.isArray(note.rem) ? note.rem : (note.balance != null ? [{ t: "", v: note.balance }] : []);
  if (note.kind === "greet") {
    const cur = remList.map((x) => `${fmtNum(x.v)} ${dayWord(x.v)} ${x.t || ""}`.trim()).join("، ");
    host.innerHTML = `<div class="renew-note greet">
      <p class="rn-hi">${esc(t("greetHi"))} ${esc(note.name || "")}</p>
      <p class="rn-title">${esc(t("greetTitle"))}</p>
      <p class="rn-val">${esc(t("greetCurrent", cur))}</p>
      ${note.newCarry != null ? `<p class="rn-carry rn-carry-total">${esc(t("greetPrevious", fmtNum(note.newCarry)))}</p>` : ""}
      <button class="btn btn-sm" id="rnOk" type="button">${esc(t("renewNoticeOk"))}</button>
    </div>`;
    const gb = $("rnOk");
    if (gb) gb.addEventListener("click", () => { host.innerHTML = ""; });
    return;
  }
  host.innerHTML = `<div class="renew-note">
    <p class="rn-hi">${esc(t("renewNoticeHi"))} ${esc(note.name || "")} ${esc(t("renewNoticeTitle"))}</p>
    <p class="rn-label">${esc(t("renewNoticeAdded"))}</p>
    ${addList.map((x) => line(x.v, x.t)).join("")}
    <p class="rn-label">${esc(t("renewNoticeBalance"))}</p>
    ${remList.map((x) => line(x.v, x.t)).join("")}
    ${note.oldCarry != null ? `<p class="rn-carry">${esc(t("renewNoticeCarried", fmtNum(note.oldCarry)))}</p>` : ""}
    ${note.newCarry != null ? `<p class="rn-carry rn-carry-total">${esc(t("renewNoticeCarryTotal", fmtNum(note.newCarry)))}</p>` : ""}
    <button class="btn btn-sm" id="rnOk" type="button">${esc(t("renewNoticeOk"))}</button>
  </div>`;
  const b = $("rnOk");
  if (b) b.addEventListener("click", () => { host.innerHTML = ""; });
}




/* --------------------------------------------------------------- تشخيص */
/* سطر صغير في اللوحة بيقول التطبيق شايف إيه بالظبط. مافيش فيه أي بيانات حساسة،
   والغرض منه إننا نعرف من شاشة الموبايل نفسه إحنا على أي إصدار وإيه اللي ناقص. */
const ML_BUILD = (function () {
  try {
    const tags = Array.prototype.slice.call(document.scripts || []);
    for (let i = 0; i < tags.length; i++) {
      const m = /app\.js\?v=(\d+)/.exec(tags[i].src || "");
      if (m) return m[1];
    }
  } catch (e) {}
  return "?";
})();

function renderDiag() {
  const el = $("adminDiag");
  if (!el) return;
  const pkc = (typeof window.PublicKeyCredential !== "undefined") ? "نعم" : "لا";
  const credCreate = (navigator.credentials && navigator.credentials.create) ? "نعم" : "لا";
  const platform = (BIO_SUPPORTED ? "مدعومة" : "غير مدعومة");
  let mine = null;
  try { mine = (state.admins || []).find((a) => state.me && a.name === state.me.name) || null; } catch (e) {}
  // «غير معروف» بس وقت التحميل الحقيقي؛ بعد ما البيانات توصل لازم تقول مسجلة أو لأ
  const bio = mine ? (mine.biometric ? "مسجلة" : "غير مسجلة")
    : ((state.me && state.me.name) ? "مش معروف" : "لسه بيتحمّل");
  const me = state.me && state.me.name ? state.me.name : "—";
  const secure = (window.isSecureContext ? "نعم" : "لا");
  el.textContent = "تشخيص · الملف " + ML_BUILD +
    " · المنصة " + platform +
    " · بصمة المسؤول " + bio +
    " · PKC " + pkc + "/" + credCreate +
    " · آمن " + secure +
    " · " + location.hostname +
    " · " + me;
}

/* --------------------------------------------------------------- بصمة الموبايل للمسؤول */
/* الاعتماد مربوط باسم المسؤول، ومفصول تماماً عن اعتمادات الموظفين.
   الكود وتوابعه في مكانه؛ البصمة باب تاني لنفس اللوحة، مش بديل. */
function adminBioAvailableHere() { return BIO_SUPPORTED; }

function showAdminBioButton() {
  const btn = $("adminBioLogin");
  if (!btn) return;
  const on = adminBioAvailableHere();
  btn.classList.toggle("hidden", !on);
  const hint = $("adminBioHint");
  if (hint) hint.classList.toggle("hidden", !on);
  let big = false;
  try { big = on && localStorage.getItem("ml_bio_admin_ok") === "1"; } catch (e) {}
  const codeBtn = $("adminLoginSubmit");
  btn.classList.toggle("btn-primary", big);
  btn.classList.toggle("btn-ghost", !big);
  if (codeBtn) {
    codeBtn.classList.toggle("btn-primary", !big);
    codeBtn.classList.toggle("btn-ghost", big);
  }
}

async function doAdminBioLogin() {
  if (DEMO_ON) return window.ML_DEMO.adminBioLogin();
  alertBox("adminLoginAlert", null);
  if (!BIO_SUPPORTED) { alertBox("adminLoginAlert", "error", t("bioUnsupported")); return; }
  const btn = $("adminBioLogin");
  const otherAdminBtn = $("adminLoginSubmit");
  if (otherAdminBtn) otherAdminBtn.disabled = true;
  setBusy(btn, true);
  try {
    const begin = takePrefetch("admin") || await api({ action: "admin_wa_begin" });
    if (begin.status === "no_biometric") { alertBox("adminLoginAlert", "error", t("admBioNone")); return; }
    if (begin.status !== "ok") { alertBox("adminLoginAlert", "error", t("errAdminPass")); return; }
    let cred;
    try {
      cred = await navigator.credentials.get({
        publicKey: {
          challenge: b64uToBuf(begin.challenge),
          rpId: begin.rpId,
          allowCredentials: (begin.allow || []).map((id) => ({ type: "public-key", id: b64uToBuf(id) })),
          timeout: begin.timeout || 60000,
          userVerification: "required"
        }
      });
    } catch (e) { alertBox("adminLoginAlert", "error", t("admBioFailed")); return; }
    if (!cred) { alertBox("adminLoginAlert", "error", t("admBioFailed")); return; }
    // نفس الفكرة في اللوحة: لوحة من الكاش فورًا، والسيرفر يحدّث بعدها
    const cachedPanel = readAdminCache();
    if (cachedPanel) {
      state.adminEmployees = cachedPanel.employees;
      if (cachedPanel.me) { state.me = cachedPanel.me; state.isPrimary = !!cachedPanel.me.primary; }
      showView("viewAdmin");
      renderAdmin();
      refreshMark("viewAdmin", true);
    }
    const res = cred.response;
    const done = await api({
      action: "admin_wa_finish",
      challenge: begin.challenge,
      assertion: {
        id: bufToB64u(cred.rawId || res.userHandle || new Uint8Array()),
        clientDataJSON: bufToB64u(res.clientDataJSON),
        authenticatorData: bufToB64u(res.authenticatorData),
        signature: bufToB64u(res.signature)
      }
    });
    if (done.status === "ok") {
      state.adminToken = done.adminToken || "";
      state.adminCode = "";
      saveAdminCode("");
      state.adminEmployees = done.employees || [];
      state.autoRenew = done.autoRenew || null;
      if (done.me) state.me = done.me;
      state.isPrimary = !!(done.me && done.me.primary);
      // الرد نفسه فيه الموظفين والأدمنة والنشاط والسجل والشهر: مفيش طلب تاني بعد البصمة
      applyAdminBoot(done);
      showView("viewAdmin");
      renderAdmin();
      // الشارة تتشال لحظة ما الرد يوصل، مش بعد طلب تاني
      refreshMark("viewAdmin", false);
      // لو السيرفر القديم ما رجّعش الشهر، نجيبه لوحده (مع السيرفر الحالي مابيتنفذش)
      if (!(state.monthData && state.monthData.month === state.month)) loadMonth(state.month);
      startFeed();
      syncPush();
      return;
    }
    if (done.status === "locked") alertBox("adminLoginAlert", "error", t("errAdminLocked"));
    else if (done.status === "no_biometric") alertBox("adminLoginAlert", "error", t("admBioNone"));
    else if (done.status === "expired") alertBox("adminLoginAlert", "error", t("errSlow"));
    else alertBox("adminLoginAlert", "error", t("admBioFailed"));
    if (cachedPanel) {
      refreshMark("viewAdmin", false);
      dropAdminCache();
      state.adminEmployees = [];
      showView("viewAdminLogin");
    }
  } catch (err) {
    alertBox("adminLoginAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
    if (otherAdminBtn) otherAdminBtn.disabled = false;
    showAdminBioButton();
  }
}

/* العرض بعد دخول ناجح بالكود، لصاحب الحساب نفسه، ولو مفيش بصمة متسجلة */
function showAdminBioCard() {
  if (DEMO_ON) return;
  const host = $("adminBioCard");
  if (!host) return;
  host.innerHTML = "";
  if (!BIO_SUPPORTED) return;
  // الكارت ما يترسمش غير لما نعرف حالة البصمة فعلاً: قبل كده كان بيظهر لحظة
  // وبعدين يختفي أول ما البيانات توصل، وده اللي كان بيبان كأنه عرض وهمي
  if (!state.me || !state.me.name) return;
  const mine = (state.admins || []).find((a) => a.name === state.me.name);
  if (!mine) return;
  if (mine.biometric) return;
  host.innerHTML = `<div class="card">
    <div class="card-head"><h2 class="card-title">${esc(t("bioOfferTitle"))}</h2></div>
    <p class="card-note">${esc(t("admBioOfferBody"))}</p>
    <div class="btn-row">
      <button class="btn btn-primary" id="admBioEnroll">${esc(t("bioEnrollBtn"))}</button>
      <button class="btn btn-ghost" id="admBioLater">${esc(t("bioLaterBtn"))}</button>
    </div>
  </div>`;
  $("admBioEnroll").addEventListener("click", doAdminBioEnroll);
  $("admBioLater").addEventListener("click", () => { host.innerHTML = ""; });
}

async function doAdminBioEnroll() {
  const btn = $("admBioEnroll");
  setBusy(btn, true);
  try {
    const begin = await api({ action: "admin_wa_register_begin" });
    if (begin.status !== "ok") { alertBox("adminAlert", "error", t("bioEnrollFailed")); return; }
    let cred;
    try {
      cred = await navigator.credentials.create({
        publicKey: {
          challenge: b64uToBuf(begin.challenge),
          rp: begin.rp,
          user: { id: b64uToBuf(begin.user.id), name: begin.user.name, displayName: begin.user.displayName },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          timeout: begin.timeout || 60000,
          attestation: "none",
          authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" }
        }
      });
    } catch (e) { alertBox("adminAlert", "error", t("bioCancelled") + " [" + (e && e.name ? e.name : "?") + "]"); return; }
    if (!cred) { alertBox("adminAlert", "error", t("bioCancelled")); return; }
    const res = cred.response;
    const done = await api({
      action: "admin_wa_register_finish",
      challenge: begin.challenge,
      credential: { clientDataJSON: bufToB64u(res.clientDataJSON), attestationObject: bufToB64u(res.attestationObject) }
    });
    if (done.status === "ok") {
      try { localStorage.setItem("ml_bio_admin_ok", "1"); } catch (e) {}
      $("adminBioCard").innerHTML = "";
      alertBox("adminAlert", "ok", t("bioDone"));
      await loadAdminSide();
      return;
    }
    // كود الخادم في الرسالة: عشان نعرف السبب من غير تخمين
    alertBox("adminAlert", "error", t("bioEnrollFailed") + " [" + (done.status || "?") + "]");
  } catch (err) {
    alertBox("adminAlert", "error", errorText(err) + " [" + (err && err.kind ? err.kind : "?") + "]");
  } finally {
    setBusy(btn, false);
  }
}

async function clearAdminBio(name) {
  const data = await api({ action: "admin_wa_clear", name: name });
  if (data.status !== "ok") { alertBox("adminAlert", "error", t("errServer")); return; }
  await loadAdminSide();
  alertBox("adminAlert", "ok", t("okAdmBioCleared", name));
}

/* --------------------------------------------------------------- بصمة الموبايل */
/* بصمة الموبايل غير رقم البصمة: رقم البصمة هو رقمه في الشيت،
   وبصمة الموبايل هي صباعه على الجهاز. الاتنين مختلفين وبيتكلموا باسمين مختلفين. */
const BIO_SUPPORTED = (typeof window !== "undefined") && !!window.PublicKeyCredential && !!(navigator.credentials && navigator.credentials.create);

function bufToB64u(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uToBuf(s) {
  const b = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = b + "===".slice((b.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/* --------------------------------------------------- تحدي البصمة قبل الضغطة */
/* الشاشة بتطلب التحدي أول ما تتفتح، عشان الضغطة تدخل على بصمة الموبايل على طول
   بدل ما تستنى السيرفر. التحدي صالح خمس دقايق على السيرفر، وبنستخدمه لو عمره
   أقل من دقيقتين، وإلا بنطلب واحد جديد وقت الضغطة. */
const BIO_PREFETCH_MS = 120000;
let bioPrefetch = null;
function prefetchBio(kind) {
  if (!BIO_SUPPORTED) return;
  const payload = kind === "admin" ? { action: "admin_wa_begin" } : { action: "wa_begin" };
  api(payload, { retries: 0 })
    .then((data) => {
      if (data && data.status === "ok" && data.challenge) bioPrefetch = { kind, at: Date.now(), data };
    })
    .catch(() => {});
}
function takePrefetch(kind) {
  if (!bioPrefetch || bioPrefetch.kind !== kind) return null;
  if (Date.now() - bioPrefetch.at > BIO_PREFETCH_MS) return null;
  const data = bioPrefetch.data;
  bioPrefetch = null;
  return data;
}
function bioAvailableHere() {
  return BIO_SUPPORTED && !state.firstEntry;
}
function phoneHasPasskey() {
  try { return localStorage.getItem("ml_bio_ok") === "1"; } catch (e) { return false; }
}
function showBioLoginButton() {
  const btn = $("bioLogin");
  if (!btn) return;
  if (DEMO_ON) {
    // مفيش بصمة مسجلة على الخادم في العرض، والزرار هو الطريق الأساسي
    btn.classList.remove("hidden");
    btn.classList.add("btn-primary");
    btn.classList.remove("btn-ghost");
    const demoHint = $("bioHint");
    if (demoHint) demoHint.classList.remove("hidden");
    const demoFirst = $("loginSubmit");
    if (demoFirst) { demoFirst.classList.add("btn-ghost"); demoFirst.classList.remove("btn-primary"); }
    return;
  }
  const on = bioAvailableHere();
  btn.classList.toggle("hidden", !on);
  const hint = $("bioHint");
  if (hint) hint.classList.toggle("hidden", !on);
  // لو الموبايل ده فيه بصمة متسجلة، البصمة تبقى الزرار الكبير والرقم السري تحت
  const first = $("loginSubmit");
  const big = on && phoneHasPasskey();
  btn.classList.toggle("btn-primary", big);
  btn.classList.toggle("btn-ghost", !big);
  if (first) {
    first.classList.toggle("btn-primary", !big);
    first.classList.toggle("btn-ghost", big);
  }
}

async function doBioLogin() {
  if (DEMO_ON) return window.ML_DEMO.bioLogin();
  alertBox("loginAlert", null);
  const identifier = $("identifier").value.trim();
  if (!BIO_SUPPORTED) { alertBox("loginAlert", "error", t("bioUnsupported")); return; }
  const btn = $("bioLogin");
  const otherBtn = $("loginSubmit");
  if (otherBtn) otherBtn.disabled = true;
  setBusy(btn, true);
  try {
    // من غير رقم برضه ينفع: بنسأل عن كل الاعتمادات المسجّلة، والموبايل يعرض اللي معاه،
    // والسيرفر يعرف صاحبه من الاعتماد نفسه. لو الرقم مكتوب، الطريق القديم زي ما هو.
    // التحدي اللي اتجاب والشاشة اتفتحت بنستخدمه لو لسه طازة، وإلا بنطلب واحد جديد.
    const cached = identifier ? null : takePrefetch("emp");
    const begin = cached || await api(identifier ? { action: "wa_begin", id: identifier } : { action: "wa_begin" });
    if (begin.status === "no_biometric") { alertBox("loginAlert", "error", t("bioNone")); return; }
    if (begin.status === "blocked") { alertBox("loginAlert", "error", t("errBlocked")); return; }
    if (begin.status === "locked") { alertBox("loginAlert", "error", t("errLocked")); return; }
    if (begin.status !== "ok") { alertBox("loginAlert", "error", t("errWrong")); return; }
    let cred;
    try {
      cred = await navigator.credentials.get({
        publicKey: {
          challenge: b64uToBuf(begin.challenge),
          rpId: begin.rpId,
          allowCredentials: (begin.allow || []).map((id) => ({ type: "public-key", id: b64uToBuf(id) })),
          timeout: begin.timeout || 60000,
          userVerification: "required"
        }
      });
    } catch (e) {
      alertBox("loginAlert", "error", t("bioCancelled"));
      return;
    }
    if (!cred) { alertBox("loginAlert", "error", t("bioCancelled")); return; }
    const credId = cred.rawId ? bufToB64u(cred.rawId) : (typeof cred.id === "string" ? cred.id : "");
    state.lastCredId = credId;
    // العرض الأول من كاش الجهاز: لحظة ما الموبايل يوقّع، قبل ما السيرفر يرد
    const cachedBadge = badgeForCred(credId) || lastEmpBadge();
    const cachedEmp = readEmpCache(cachedBadge);
    if (cachedEmp) {
      enterEmployee(cachedEmp, null, null);
      refreshMark("viewEmployee", true);
    }
    const res = cred.response;
    const done = await api({
      action: "wa_finish",
      challenge: begin.challenge,
      assertion: {
        // لازم rawId: الـ id نص base64url جاهز، و Uint8Array على نص بيرجع صفر بايت
        id: cred.rawId ? bufToB64u(cred.rawId) : (typeof cred.id === "string" ? cred.id : ""),
        clientDataJSON: bufToB64u(res.clientDataJSON),
        authenticatorData: bufToB64u(res.authenticatorData),
        signature: bufToB64u(res.signature)
      }
    });
    if (done.status === "ok") {
      state.token = done.token || "";
      state.renewNotice = done.renewNotice || null;
      enterEmployee(done.employee, null, done.changes);
      return;
    }
    // السيرفر رفض: الكاش ميفضلش على الشاشة، ونرجع للدخول بالسبب
    if (cachedEmp) {
      refreshMark("viewEmployee", false);
      dropEmpCache(cachedBadge, credId);
      showView("viewLogin");
    }
    if (done.status === "locked") alertBox("loginAlert", "error", t("errLocked"));
    else if (done.status === "no_biometric") alertBox("loginAlert", "error", t("bioNone"));
    else if (done.status === "unknown_credential") alertBox("loginAlert", "error", t("errUnknownCred"));
    else if (done.status === "expired") alertBox("loginAlert", "error", t("errSlow"));
    else alertBox("loginAlert", "error", t("bioFailed"));
  } catch (err) {
    alertBox("loginAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
    if (otherBtn) otherBtn.disabled = false;
    showBioLoginButton();
  }
}

/* العرض بيتعرض بس لصاحب الحساب اللي داخل دلوقتي، وبعد الدخول.
   مافيش عرض لأي حد لسه ما دخلش، ولا على موبايل مشترك فيه حد تاني. */
function showBioCard(emp) {
  if (DEMO_ON) return;
  const host = $("bioCard");
  if (!host) return;
  host.innerHTML = "";
  if (!emp || !state.token) return;
  if (!BIO_SUPPORTED) return;
  if (emp.hasBiometric) return;
  host.innerHTML = `<div class="card">
    <div class="card-head"><h2 class="card-title">${esc(t("bioOfferTitle"))}</h2></div>
    <p class="card-note">${esc(t("bioOfferBody"))}</p>
    <div class="btn-row">
      <button class="btn btn-primary" id="bioEnroll">${esc(t("bioEnrollBtn"))}</button>
      <button class="btn btn-ghost" id="bioLater">${esc(t("bioLaterBtn"))}</button>
    </div>
  </div>`;
  $("bioEnroll").addEventListener("click", doBioEnroll);
  $("bioLater").addEventListener("click", () => { host.innerHTML = ""; });
}

async function doBioEnroll() {
  if (!state.token) return;
  const btn = $("bioEnroll");
  setBusy(btn, true);
  try {
    const begin = await api({ action: "wa_register_begin", token: state.token });
    if (begin.status === "expired") { alertBox("employeeAlert", "error", t("errSession")); return; }
    if (begin.status !== "ok") { alertBox("employeeAlert", "error", t("errServer")); return; }
    let cred;
    try {
      cred = await navigator.credentials.create({
        publicKey: {
          challenge: b64uToBuf(begin.challenge),
          rp: begin.rp,
          user: { id: b64uToBuf(begin.user.id), name: begin.user.name, displayName: begin.user.displayName },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          timeout: begin.timeout || 60000,
          attestation: "none",
          authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" }
        }
      });
    } catch (e) {
      alertBox("employeeAlert", "error", t("bioCancelled"));
      return;
    }
    if (!cred) { alertBox("employeeAlert", "error", t("bioCancelled")); return; }
    const res = cred.response;
    const done = await api({
      action: "wa_register_finish",
      token: state.token,
      challenge: begin.challenge,
      credential: {
        clientDataJSON: bufToB64u(res.clientDataJSON),
        attestationObject: bufToB64u(res.attestationObject)
      }
    });
    if (done.status === "ok") {
      try { localStorage.setItem("ml_bio_ok", "1"); } catch (e) {}
      if (state.employee) state.employee.hasBiometric = true;
      $("bioCard").innerHTML = "";
      alertBox("employeeAlert", "ok", t("bioDone"));
      return;
    }
    // expired بعد محاولة معادة: أول محاولة غالبًا وصلت، فنقول جرّب تاني مش "ما قدرناش"
    alertBox("employeeAlert", "error", done.status === "expired" ? t("errSlow") : t("bioEnrollFailed"));
  } catch (err) {
    alertBox("employeeAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
  }
}

function enterEmployee(emp, message, changes) {
  state.employee = emp;  state.changes = changes || null;
  state.noticeDismissed = false;
  showView("viewEmployee");
  renderEmployee();
  showRenewNotice(state.renewNotice);
  state.renewNotice = null;
  showRenewSoon(emp);
  showEmpPush(emp);
  showBioCard(emp);
  if (message) alertBox("employeeAlert", "ok", message);
  $("identifier").value = ""; $("password").value = ""; if ($("loginMobile")) $("loginMobile").value = "";
  if ($("confirmPass")) $("confirmPass").value = "";
  if (state.firstEntry) exitFirstEntry();
  saveEmpCache(emp, state.lastCredId || "");
  refreshMark("viewEmployee", false);
}

/* --------------------------------------------------- كاش الجهاز للعرض الأول */
// الغرض: الشاشة تظهر في اللحظة اللي الموبايل يوقّع فيها، والسيرفر يحدّث بعدها.
// الكاش للجهاز ده وبصاحب الاعتماد نفسه، وبيتمسح مع أي رفض أو خروج.
const EMP_CACHE_MAX_MS = 7 * 24 * 3600 * 1000;

function cacheGet(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
  catch (e) { console.warn("[ml cache] read failed", key, e); return null; }
}
function cacheSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { console.warn("[ml cache] write failed", key, e); }
}
function cacheDel(key) { try { localStorage.removeItem(key); } catch (e) { console.warn("[ml cache] delete failed", key, e); } }

function saveEmpCache(emp, credId) {
  if (DEMO_ON) return;
  if (!emp || !emp.id) return;
  const rec = { emp: emp, at: Date.now() };
  cacheSet("ml:emp:" + emp.id, rec);
  // آخر موظف دخل على الجهاز ده: بيخلّي العرض الأول يشتغل حتى لو الدخول اللي قبله كان بالكود
  cacheSet("ml:lastEmp", { badge: emp.id, at: rec.at });
  if (credId) cacheSet("ml:cred:" + credId, { badge: emp.id, at: rec.at });
}
function lastEmpBadge() {
  const rec = cacheGet("ml:lastEmp");
  if (!rec || !rec.badge) return null;
  if (Date.now() - rec.at > EMP_CACHE_MAX_MS) { cacheDel("ml:lastEmp"); return null; }
  return rec.badge;
}
function readEmpCache(badge) {
  if (!badge) return null;
  const rec = cacheGet("ml:emp:" + badge);
  if (!rec || !rec.emp || !rec.at) return null;
  if (Date.now() - rec.at > EMP_CACHE_MAX_MS) { cacheDel("ml:emp:" + badge); return null; }
  return rec.emp;
}
function badgeForCred(credId) {
  const rec = credId ? cacheGet("ml:cred:" + credId) : null;
  if (!rec || !rec.badge) return null;
  if (Date.now() - rec.at > EMP_CACHE_MAX_MS) { cacheDel("ml:cred:" + credId); return null; }
  return rec.badge;
}
function dropEmpCache(badge, credId) {
  if (badge) cacheDel("ml:emp:" + badge);
  if (credId) cacheDel("ml:cred:" + credId);
}
function saveAdminCache(employees, me) {
  if (DEMO_ON) return;
  if (!employees || !employees.length) return;
  cacheSet("ml:admin", { employees: employees, me: me || null, at: Date.now() });
}
function readAdminCache() {
  const rec = cacheGet("ml:admin");
  if (!rec || !rec.employees || !rec.at) return null;
  if (Date.now() - rec.at > EMP_CACHE_MAX_MS) { cacheDel("ml:admin"); return null; }
  return rec;
}
function dropAdminCache() { cacheDel("ml:admin"); }

// شارة «بيتحدّث…» ما تختفيش غير لما السيرفر يرد فعلًا
function refreshMark(hostId, on) {
  const host = $(hostId);
  if (!host) return;
  let el = host.querySelector(".refresh-mark");
  if (on) {
    if (!el) {
      el = document.createElement("div");
      el.className = "refresh-mark";
      el.setAttribute("style", "display:inline-block;margin:8px auto 0;padding:3px 12px;border-radius:999px;font-size:12px;background:rgba(128,128,128,.18);opacity:.9;text-align:center");
      el.textContent = t("refreshing");
      host.insertBefore(el, host.firstChild);
    }
  } else if (el) {
    el.remove();
  }
}

function applyAdminBoot(data) {
  if (!data || data.status !== "ok") return;
  if (data.employees) state.adminEmployees = data.employees;
  if (data.admins) state.admins = data.admins;
  if (data.me) { state.me = data.me; state.isPrimary = !!data.me.primary; }
  if (data.activity) { state.activity = data.activity; state.activitySig = JSON.stringify(data.activity); }
  if (data.log) state.log = data.log;
  if (data.autoRenew) state.autoRenew = data.autoRenew;
  // الشهر الحالي بييجي مع admin_boot نفسه، فمفيش طلب تاني عند الفتح
  if (data.month && data.month.month === state.month) state.monthData = data.month;
  saveAdminCache(state.adminEmployees, state.me);
  showAdminBioCard();
  renderDiag();
}

/* --------------------------------------------------------------- الإدارة */
async function doAdminLogin(e) {
  e.preventDefault();
  alertBox("adminLoginAlert", null);
  const adminCode = $("adminPass").value.trim();
  // خانة فاضية مش "كود غلط": الكود مش بيتبعت أصلاً، والرسالة القديمة كانت بتضلّل
  if (!adminCode) { alertBox("adminLoginAlert", "error", t("errAdminPassEmpty")); return; }
  const btn = $("adminLoginSubmit");
  setBusy(btn, true);
  $("adminList").innerHTML = skeleton(3);
  try {
    const data = await api({ action: "admin_boot", adminCode });
    if (data.status === "wrong_admin") { alertBox("adminLoginAlert", "error", t("errAdminPass")); return; }
    state.adminCode = adminCode;
    saveAdminCode(adminCode);
    applyAdminBoot(data);
    showView("viewAdmin");
    $("adminPass").value = "";
    renderAdmin();
    // لو الشهر جاي مع admin_boot مابنطلبوش تاني؛ لو مش مطابق أو السيرفر لسه قديم بنجيبه لوحده
    if (!(state.monthData && state.monthData.month === state.month)) loadMonth(state.month);
    startFeed();
    syncPush();
  } catch (err) {
    alertBox("adminLoginAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
  }
}
/* الكود المحفوظ للتاب بس، ومش بيتبعت لوحده بعد الريفريش (شوف adminCode فوق) */

/* العمالة الدائمة مش بتاخد تنبيهات تجديد خالص: بيتجددوا أول السنة وكلنا عارفين.
   نوع التعاقد الفاضي بيتعامل كأنه متعاقد، عشان محدش يسقط من التنبيه بالغلط. */
// نفس تطبيع السيرفر بالحرف: أ/إ/آ ← ا، ى ← ي، تشكيل يتشال، وكل المسافات تتشال.
// قبل كده كان مقارنة حرفية، فأي خانة مكتوبة بإيد مختلفة كانت هتعدّي من غير ما ناخد بالنا.
function normContract(v) {
  return String(v == null ? "" : v)
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي")
    .replace(/[\u064B-\u0652]/g, "").replace(/\s+/g, "").trim();
}
function isPermanent(emp) {
  return normContract(emp && emp.contractType) === normContract("عمالة دائمة");
}
function renewSoon(emp) { return !isPermanent(emp) && typeof emp.renewalInDays === "number" && emp.renewalInDays >= 0 && emp.renewalInDays <= 30; }
function visibleEmployees() {
  let list = state.adminEmployees.slice();
  if (state.filter === "renew") list = list.filter(renewSoon);
  const q = normDigits(state.query).trim().toLowerCase();
  if (q) list = list.filter((e) => String(e.id).toLowerCase().includes(q) || String(e.name).toLowerCase().includes(q) || String(e.mobile || "").includes(q));
  if (state.sortLow) list.sort((a, b) => heroNumber(a) - heroNumber(b));
  else list.sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
  return list;
}
function heroNumber(emp) {
  const annual = emp.leaves[0];
  const n = annual ? Number(normDigits(annual.remaining)) : NaN;
  return isNaN(n) ? 9999 : n;
}
function statusPill(emp) {
  if (emp.locked) return `<span class="status locked">${t("statusLocked")}</span>`;
  if (emp.blocked) return `<span class="status blocked">${t("statusBlocked")}</span>`;
  if (!emp.hasPassword) return `<span class="status new">${t("statusNew")}</span>`;
  return `<span class="status ok">${t("statusActive")}</span>`;
}
const BADGE_COLORS = {
  gold: "badge-gold", "ذهبي": "badge-gold", "ذهبية": "badge-gold",
  silver: "badge-silver", "فضي": "badge-silver", "فضية": "badge-silver",
  bronze: "badge-bronze", "برونزي": "badge-bronze", "برونزية": "badge-bronze",
  red: "badge-red", "أحمر": "badge-red", "حمراء": "badge-red",
  blue: "badge-blue", "أزرق": "badge-blue", "زرقاء": "badge-blue"
};
function badgeClass(color) {
  const key = String(color == null ? "" : color).trim().toLowerCase();
  return BADGE_COLORS[key] || "badge-neutral";
}
function badgeChip(emp) {
  const text = String(emp && emp.badge ? emp.badge : "").trim();
  if (!text) return "";
  return `<span class="badge-chip ${badgeClass(emp.badgeColor)}">${esc(text)}</span>`;
}
function personCard(emp) {
  const open = state.openPerson === emp.id;
  const annual = emp.leaves[0] || {};
  const casual = emp.leaves[1] || {};
  const hero = heroNumber(emp);
  const heroText = hero === 9999 ? "—" : hero;
  const lowClass = hero !== 9999 && hero <= 5 ? "is-low" : "";
  const wa = emp.mobile ? `https://wa.me/2${String(emp.mobile).replace(/^0/, "")}` : "";
  const detail = open ? `
    <div class="detail">
      <dl class="kv">
        ${emp.leaves.map((l) => `<div class="trio-cell"><dt>${esc(l.type)}</dt><dd class="trio">` +
          `<span><b class="num">${esc(l.total === "" ? "—" : fmtNum(l.total))}</b><i>${t("entitled")}</i></span>` +
          `<span><b class="num">${esc(l.used === "" ? "—" : fmtNum(l.used))}</b><i>${t("used")}</i></span>` +
          `<span><b class="num">${esc(l.remaining === "" ? "—" : fmtNum(l.remaining))}</b><i>${t("remaining")}</i></span>` +
          `</dd></div>`).join("")}
        <div><dt>${t("previous")}</dt><dd class="num">${emp.previousBalance === "" ? t("notGiven") : esc(fmtNum(emp.previousBalance))}</dd></div>
        <div><dt>${t("deducted")}</dt><dd class="num">${emp.deducted === "" ? t("notGiven") : esc(fmtNum(emp.deducted))}</dd></div>
        ${isPermanent(emp) ? "" : `<div><dt>${t("renewal")}</dt><dd>${emp.renewalDate ? esc(fmtDate(emp.renewalDate)) : t("notGiven")}</dd></div>
        <div><dt>${t("renewalIn")}</dt><dd>${typeof emp.renewalInDays === "number" ? `<span class="num">${esc(days(emp.renewalInDays))}</span>` : t("notGiven")}</dd></div>`}
        <div><dt>${t("contract")}</dt><dd>${emp.contractType ? esc(emp.contractType) : t("notGiven")}</dd></div>
        <div><dt>${t("mobile")}</dt><dd>${emp.mobile ? `<span dir="ltr" class="num">${esc(emp.mobile)}</span>` : t("noMobile")}</dd></div>
      </dl>
      ${emp.mobile ? `<div class="contact">
        <a class="btn btn-sm btn-wa" href="${wa}" target="_blank" rel="noopener">${t("whatsapp")}</a>
        <a class="btn btn-sm btn-call" href="tel:${esc(emp.mobile)}">${t("call")}</a>
      </div>` : ""}
      <div class="daybox">
        <p class="daybox-title">${t("daysAdd")} / ${t("daysCut")} / ${t("daysSet")}</p>
        ${emp.leaves.map((l, i) => `<div class="dayrow">
          <span class="dayrow-type">${esc(l.type || "")}</span>
          <span class="dayrow-val num">${esc(l.remaining === "" ? "—" : fmtNum(l.remaining))}</span>
          <button class="btn btn-sm btn-ghost" data-act="days" data-id="${esc(emp.id)}" data-i="${i}" data-mode="add">＋</button>
          <button class="btn btn-sm btn-danger" data-act="days" data-id="${esc(emp.id)}" data-i="${i}" data-mode="cut">−</button>
          <button class="btn btn-sm btn-ghost" data-act="days" data-id="${esc(emp.id)}" data-i="${i}" data-mode="set">=</button>
        </div>`).join("")}
      </div>
      <div class="inline-host" id="inline-${esc(emp.id)}"></div>
      <div class="contact" style="margin-top:12px">
        ${emp.locked ? `<button class="btn btn-sm btn-primary" data-act="unlock" data-id="${esc(emp.id)}">${t("unlockBtn")}</button>` : ""}
        <button class="btn btn-sm btn-ghost" data-act="statement" data-id="${esc(emp.id)}">${t("stmtBtn")}</button>
        <button class="btn btn-sm btn-ghost" data-act="pass" data-id="${esc(emp.id)}">${t("changePass")}</button>
        <button class="btn btn-sm btn-ghost" data-act="mobile" data-id="${esc(emp.id)}">${t("mobileFixBtn")}</button>
        ${emp.hasBiometric ? `<button class="btn btn-sm btn-ghost" data-act="bioclear" data-id="${esc(emp.id)}">${t("bioFixBtn")}</button>` : ""}
        <button class="btn btn-sm ${emp.blocked ? "btn-ghost" : "btn-primary"}" data-act="block" data-id="${esc(emp.id)}">${emp.blocked ? t("unblock") : t("block")}</button>
        ${state.isPrimary ? `<button class="btn btn-sm btn-danger" data-act="delete" data-id="${esc(emp.id)}">${t("deleteBtn")}</button>` : ""}
      </div>
    </div>` : "";
  return `<article class="person ${open ? "is-open" : ""}">
    <button class="person-row" data-act="toggle" data-id="${esc(emp.id)}" aria-expanded="${open}">
      <div class="person-id">
        <p class="person-name">${esc(emp.name)}${badgeChip(emp)}</p>
        <p class="person-sub">
          <span>${t("employeeNo")} <b class="num">${esc(fmtNum(emp.id))}</b></span>
          <span>${esc(annual.type || "")} <b class="num">${esc(annual.remaining === "" || annual.remaining === undefined ? "—" : fmtNum(annual.remaining))}</b></span>
          <span>${esc(casual.type || "")} <b class="num">${esc(casual.remaining === "" || casual.remaining === undefined ? "—" : fmtNum(casual.remaining))}</b></span>
          ${typeof emp.renewalInDays === "number" ? `<span class="num" style="white-space:nowrap">${esc(t("renewDue", emp.renewalInDays))}</span>` : ""}
          ${statusPill(emp)}
        </p>
      </div>
      <div class="person-hero"><div class="big num ${lowClass}">${esc(heroText === "—" ? "—" : fmtNum(heroText))}</div><div class="unit">${t("remaining")}</div></div>
    </button>
    ${detail}
  </article>`;
}
/* --------------------------------------------------------------- السجل الشهري */
const reqId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function monthKeyOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function monthShift(m, delta) {
  const [y, mo] = String(m).split("-").map(Number);
  return monthKeyOf(new Date(y, mo - 1 + delta, 1));
}
function monthLabel(m) {
  const [y, mo] = String(m).split("-").map(Number);
  if (!y || !mo) return String(m);
  return new Date(y, mo - 1, 1).toLocaleDateString(state.lang === "ar" ? "ar-EG" : "en-GB", { month: "long", year: "numeric" });
}
async function loadMonth(m) {
  const next = m || monthKeyOf(new Date());
  if (next !== state.month) { state.month = next; state.monthData = null; }
  renderMonth();
  try {
    const data = await api({ action: "admin_month", adminCode: state.adminCode, month: state.month });
    if (data && data.status === "ok") state.monthData = data;
  } catch (err) {}
  renderMonth();
}
function allTypes() {
  const out = [];
  (state.adminEmployees || []).forEach((e) => (e.leaves || []).forEach((l) => {
    if (l.type && out.indexOf(l.type) < 0) out.push(l.type);
  }));
  if (out.indexOf("مرضي") < 0) out.push("مرضي");
  return out;
}
function renderMonth() {
  const box = $("monthCard");
  if (!box) return;
  const m = state.month;
  const data = state.monthData;
  const ready = !!(data && data.month === m);
  const isPast = m < monthKeyOf(new Date());
  const months = (data && data.months) || [m];
  const opts = months.indexOf(m) < 0 ? [m].concat(months) : months;
  const rows = ready ? data.employees.map((e) => {
    const chips = [];
    (e.types || []).forEach((ty) => {
      if (ty.days) chips.push(`<span class="mv-type">${esc(ty.type)} <b class="num">${esc(fmtNum(ty.days))}</b></span>`);
      if (ty.recorded) chips.push(`<span class="mv-type mv-rec">${esc(ty.type)} <b class="num">${esc(fmtNum(ty.recorded))}</b> <i>${esc(t("recordedTag"))}</i></span>`);
    });
    const notes = (e.notes || []).map((n) => `<span class="mv-note">${esc(n.type)} ${esc(fmtNum(n.days))} ${esc(days(n.days))}${n.note ? " — " + esc(n.note) : ""}</span>`).join(" ");
    return `<li class="mv-row">
      <div class="mv-name">${esc(e.name)}<span class="mv-id num">${esc(fmtNum(e.id))}</span></div>
      <div class="mv-types">${chips.join("") || `<span class="mv-none">${esc(t("monthNoDays"))}</span>`}</div>
      <div class="mv-total"><b class="num">${esc(fmtNum(e.taken))}</b><i>${esc(t("monthTaken"))}</i></div>
      ${notes ? `<div class="mv-notes">${notes}</div>` : ""}
    </li>`;
  }).join("") : "";
  const empOpts = (state.adminEmployees || []).map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("");
  const typeOpts = allTypes().map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
  const form = isPast ? `
    <div class="month-note-form">
      <p class="card-note mv-form-title">${esc(t("backfillTitle"))}</p>
      <p class="card-note mv-warn">${esc(t("backfillWarn"))}</p>
      <div class="toolbar-row">
        <select id="bfEmp" class="month-select" aria-label="${esc(t("monthSickAdd"))}">${empOpts}</select>
        <select id="bfType" class="month-select" aria-label="${esc(t("backfillType"))}">${typeOpts}</select>
        <input id="bfDays" type="text" inputmode="numeric" dir="ltr" placeholder="0" class="sick-input" aria-label="${esc(t("backfillDays"))}" />
      </div>
      <div class="toolbar-row">
        <input id="bfNote" type="text" placeholder="${esc(t("backfillNote"))}" class="bf-note" aria-label="${esc(t("backfillNote"))}" />
        <button class="btn btn-sm btn-primary" type="button" id="bfAdd">${esc(t("backfillAdd"))}</button>
      </div>
    </div>` : `
    <div class="month-note-form">
      <p class="card-note">${esc(t("currentMonthHint"))}</p>
      <p class="card-note">${esc(t("monthNoteHint"))}</p>
      <div class="toolbar-row">
        <select id="sickEmp" class="month-select" aria-label="${esc(t("monthSickAdd"))}">${empOpts}</select>
        <input id="sickDays" type="text" inputmode="numeric" dir="ltr" placeholder="0" class="sick-input" aria-label="${esc(t("monthSickDays"))}" />
        <button class="btn btn-sm btn-primary" type="button" id="sickAdd">${esc(t("monthSickAdd"))}</button>
      </div>
    </div>`;
  box.innerHTML = `<div class="card">
    <div class="card-head"><h2 class="card-title">${esc(t("monthTitle"))}</h2></div>
    <div class="month-bar">
      <button class="btn btn-sm btn-ghost" type="button" data-mv="prev" aria-label="${esc(t("monthPrev"))}">‹</button>
      <div class="month-now"><b>${esc(monthLabel(m))}</b><span class="num">${esc(fmtNum(m))}</span></div>
      <button class="btn btn-sm btn-ghost" type="button" data-mv="next" aria-label="${esc(t("monthNext"))}">›</button>
    </div>
    <select id="monthSelect" class="month-select" aria-label="${esc(t("monthPick"))}">
      ${opts.map((x) => `<option value="${esc(x)}"${x === m ? " selected" : ""}>${esc(monthLabel(x))}</option>`).join("")}
    </select>
    <p class="card-note">${esc(t("monthNote"))}</p>
    ${ready ? (rows ? `<ul class="mv-list">${rows}</ul>` : `<p class="card-note">${esc(t("monthEmpty"))}</p>`) : `<p class="card-note">${esc(t("monthLoading"))}</p>`}
    <p class="card-note mv-starts">${esc(t("monthStarts"))}</p>
    ${form}
  </div>`;
  box.querySelectorAll("[data-mv]").forEach((b) => b.addEventListener("click", () => loadMonth(monthShift(state.month, b.getAttribute("data-mv") === "next" ? 1 : -1))));
  const sel = $("monthSelect");
  if (sel) sel.addEventListener("change", () => loadMonth(sel.value));
  const add = $("sickAdd");
  if (add) add.addEventListener("click", addSickNote);
  const bf = $("bfAdd");
  if (bf) bf.addEventListener("click", addBackfill);
}
async function addSickNote() {
  const emp = $("sickEmp"), daysEl = $("sickDays"), btn = $("sickAdd");
  if (!emp || !daysEl || !btn) return;
  const amount = normDigits(daysEl.value).trim();
  if (!/^[0-9]+$/.test(amount) || Number(amount) <= 0) { alertBox("adminAlert", "error", t("errBadDays")); return; }
  setBusy(btn, true);
  try {
    const data = await api({ action: "admin_note", id: emp.value, days: amount, month: state.month, reqId: reqId(), adminCode: state.adminCode });
    if (!data || data.status !== "ok") throw Object.assign(new Error("x"), { kind: "server" });
    daysEl.value = "";
    await loadMonth(state.month);
    alertBox("adminAlert", "ok", t("okSickNote", fmtNum(amount), monthLabel(state.month)));
  } catch (err) {
    alertBox("adminAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
  }
}
async function addBackfill() {
  const emp = $("bfEmp"), type = $("bfType"), daysEl = $("bfDays"), noteEl = $("bfNote"), btn = $("bfAdd");
  if (!emp || !type || !daysEl || !btn) return;
  const amount = normDigits(daysEl.value).trim();
  if (!/^[0-9]+$/.test(amount) || Number(amount) <= 0) { alertBox("adminAlert", "error", t("errBadDays")); return; }
  setBusy(btn, true);
  try {
    const data = await api({ action: "admin_backfill", id: emp.value, type: type.value, days: amount, note: noteEl ? noteEl.value.trim() : "", month: state.month, reqId: reqId(), adminCode: state.adminCode });
    if (data && data.status === "duplicate") { alertBox("adminAlert", "warn", t("backfillDup")); return; }
    if (data && data.status === "not_past") { alertBox("adminAlert", "error", t("backfillNotPast")); return; }
    if (!data || data.status !== "ok") throw Object.assign(new Error("x"), { kind: "server" });
    daysEl.value = "";
    if (noteEl) noteEl.value = "";
    await loadMonth(state.month);
    alertBox("adminAlert", "ok", t("backfillDone", fmtNum(amount), type.value, monthLabel(state.month)));
  } catch (err) {
    alertBox("adminAlert", "error", errorText(err));
  } finally {
    setBusy(btn, false);
  }
}
function renderAdmin() {
  const list = visibleEmployees();
  setText("countAll", fmtNum(state.adminEmployees.length));
  setText("countRenew", fmtNum(state.adminEmployees.filter(renewSoon).length));
  setText("adminCount", t("results", state.adminEmployees.length));
  $("chipAll").setAttribute("aria-pressed", String(state.filter === "all"));
  $("chipRenew").setAttribute("aria-pressed", String(state.filter === "renew"));
  $("chipSort").setAttribute("aria-pressed", String(state.sortLow));
  const bell = $("bellDot");
  if (bell) bell.classList.toggle("hidden", state.adminEmployees.filter(renewSoon).length === 0);

  if (!state.adminEmployees.length) {
    $("adminList").innerHTML = emptyState(t("emptySheet"), t("emptySheetHint"), '<path d="M4 6h16M4 12h16M4 18h10"/>');
    return;
  }
  if (!list.length) {
    $("adminList").innerHTML = state.filter === "renew"
      ? emptyState(t("emptyRenew"), t("emptyRenewHint"), '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
      : emptyState(t("emptySearch"), t("emptySearchHint"), '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
    return;
  }
  $("adminList").innerHTML = list.map(personCard).join("");
  renderBrief();
  renderMonth();
  renderAdmins();
  renderPush();
  if (typeof showAdminBioCard === "function") showAdminBioCard();
}
async function adminAct(act, id, extra, mode) {
  const emp = state.adminEmployees.find((e) => String(e.id) === String(id));
  if (!emp) return;
  if (act === "toggle") { state.openPerson = state.openPerson === id ? null : id; renderAdmin(); return; }
  if (act === "pass") {
    inlineForm($("inline-" + emp.id), {
      label: t("codeLabel", emp.name),
      hint: t("codeHint"),
      fields: [{ type: "text", dir: "ltr", placeholder: "••••", label: t("newPassLabel") }],
      onOk: async (vals) => {
        const value = vals[0];
        if (value && value.length < 4) { alertBox("adminAlert", "error", t("errWeak")); return; }
        try {
          const data = await api({ action: "admin_set_password", id: emp.id, newPassword: value, adminCode: state.adminCode });
          if (data.status !== "ok") throw Object.assign(new Error("x"), { kind: "server" });
          await refreshAdmin();
          alertBox("adminAlert", "ok", value ? t("okPassChanged", emp.name) : t("okPassCleared", emp.name));
        } catch (err) { alertBox("adminAlert", "error", errorText(err)); }
      }
    });
    return;
  }
  if (act === "mobile") {
    inlineForm($("inline-" + emp.id), {
      label: t("mobileFixLabel", emp.name),
      hint: t("mobileFixHint"),
      fields: [{ type: "tel", dir: "ltr", inputmode: "tel", placeholder: "01xxxxxxxxx", value: emp.mobile || "", label: t("mobileLabel") }],
      onOk: async (vals) => {
        const value = String(vals[0] || "").trim();
        try {
          const data = await api({ action: "admin_set_mobile", id: emp.id, newMobile: value, adminCode: state.adminCode });
          if (data.status === "mobile_taken") { alertBox("adminAlert", "error", t("errMobileTaken")); return; }
          if (data.status === "bad_mobile") { alertBox("adminAlert", "error", t("errMobileBad")); return; }
          if (data.status !== "ok") throw Object.assign(new Error("x"), { kind: "server" });
          await refreshAdmin();
          alertBox("adminAlert", "ok", value ? t("okMobileChanged", emp.name) : t("okMobileCleared", emp.name));
        } catch (err) { alertBox("adminAlert", "error", errorText(err)); }
      }
    });
    return;
  }
  if (act === "bioclear") {
    const data = await api({ action: "admin_clear_biometric", id: emp.id, adminCode: state.adminCode });
    if (data.status !== "ok") { alertBox("adminAlert", "error", t("errServer")); return; }
    await refreshAdmin();
    alertBox("adminAlert", "ok", t("okBioCleared", emp.name));
    return;
  }
  if (act === "unlock") {
    const data = await api({ action: "admin_unlock", id: emp.id, adminCode: state.adminCode });
    if (data.status !== "ok") { alertBox("adminAlert", "error", t("errServer")); return; }
    await refreshAdmin();
    alertBox("adminAlert", "ok", t("okUnlocked"));
    return;
  }
  if (act === "days") {
    const index = Number(extra);
    const leave = emp.leaves[index] || {};
    // نفس المرجع لو تكرر نفس التعديل: إعادة المحاولة بعد انقطاع لا تُطبَّق مرتين
    const adjKey = emp.id + "|" + index + "|" + mode;
    if (!state.pendingAdj) state.pendingAdj = {};
    const rid = state.pendingAdj[adjKey] || (state.pendingAdj[adjKey] = reqId());
    inlineForm($("inline-" + emp.id), {
      label: t("daysLabel", leave.type || "", mode),
      hint: mode === "set" ? "" : t("daysHint"),
      fields: [{ type: "text", inputmode: "numeric", dir: "ltr", placeholder: "0", label: t("daysAdd") }],
      onOk: async (vals) => {
        const amount = vals[0];
        if (!amount) return;
        const data = await api({ action: "admin_adjust", id: emp.id, typeIndex: index, mode: mode === "set" ? "set" : (mode === "add" ? "add" : "delta"), days: mode === "cut" ? "-" + amount : amount, reqId: rid, adminCode: state.adminCode });
        if (data && data.status === "ok" && data.duplicate) {
          delete state.pendingAdj[adjKey];
          await refreshAdmin();
          alertBox("adminAlert", "warn", t("alreadyApplied"));
          return;
        }
        if (data.status !== "ok") {
          const map = { negative: t("errNegative"), bad_cell: t("errServer"), empty_type: t("errServer") };
          alertBox("adminAlert", "error", map[data.status] || t("errServer"));
          return;
        }
        delete state.pendingAdj[adjKey];
        await refreshAdmin();
        alertBox("adminAlert", "ok", t("okDays", leave.type || "", data.cell));
      }
    });
    return;
  }
  if (act === "statement") { await openStatement(emp); return; }
  if (act === "delete") {
    if (!state.isPrimary) { alertBox("adminAlert", "error", t("errNotAllowed")); return; }
    if (!window.confirm(t("confirmDelete", emp.name))) return;
    if (!window.confirm(t("confirmDelete", emp.name))) return;
    const data = await api({ action: "admin_archive", id: emp.id, adminCode: state.adminCode });
    if (data.status === "not_allowed") { alertBox("adminAlert", "error", t("errNotAllowed")); return; }
    if (data.status !== "ok") { alertBox("adminAlert", "error", t("errServer")); return; }
    await refreshAdmin();
    alertBox("adminAlert", "warn", t("okArchived", emp.name));
    return;
  }
  if (act === "block") {
    const next = !emp.blocked;
    if (next && !window.confirm(t("confirmBlock", emp.name))) return;
    try {
      const data = await api({ action: "admin_block", id: emp.id, blocked: next, adminCode: state.adminCode });
      if (data.status !== "ok") throw Object.assign(new Error("x"), { kind: "server" });
      await refreshAdmin();
      alertBox("adminAlert", next ? "warn" : "ok", next ? t("okBlocked", emp.name) : t("okUnblocked", emp.name));
    } catch (err) { alertBox("adminAlert", "error", errorText(err)); }
  }
}
/* --------------------------------------------------------------- كشف للطباعة */
function stmtArea() {
  let area = $("printArea");
  if (!area) {
    area = document.createElement("div");
    area.id = "printArea";
    area.className = "print-area";
    document.body.appendChild(area);
  }
  return area;
}
async function openStatement(emp) {
  if (!state.monthData || state.monthData.month !== state.month) await loadMonth(state.month);
  const data = state.monthData || { employees: [] };
  const row = (data.employees || []).find((e) => String(e.id) === String(emp.id)) || { types: [], moves: [], notes: [], taken: 0 };
  const moves = (row.moves || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const types = (emp.leaves || []).map((l) => `<tr>
      <td>${esc(l.type || "")}</td>
      <td class="n">${esc(l.total === "" ? "—" : fmtNum(l.total))}</td>
      <td class="n">${esc(l.used === "" ? "—" : fmtNum(l.used))}</td>
      <td class="n">${esc(l.remaining === "" ? "—" : fmtNum(l.remaining))}</td>
    </tr>`).join("");
  const moveRows = moves.length
    ? moves.map((m) => `<tr>
        <td class="n">${esc(m.at || "")}</td>
        <td>${esc(m.type || "")}</td>
        <td class="n">${esc(fmtNum(m.days))}</td>
        <td class="n">${esc(fmtNum(m.used))}</td>
        <td>${esc(m.cause || "")}</td>
        <td>${esc(m.by || "")}</td>
        <td>${esc(m.note || "")}</td>
      </tr>`).join("")
    : `<tr><td colspan="7" class="empty">${esc(t("stmtNoMoves"))}</td></tr>`;
  const now = new Date();
  const printed = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const area = stmtArea();
  area.innerHTML = `<div class="sheet" dir="rtl">
    <header class="sh-head">
      <div>
        <p class="sh-org">${esc(t("org"))}</p>
        <h1>${esc(t("stmtTitle"))}</h1>
      </div>
      <div class="sh-month"><span>${esc(t("stmtMonth"))}</span><b>${esc(monthLabel(state.month))}</b></div>
    </header>
    <table class="sh-kv">
      <tr><th>${esc(t("stmtPerson"))}</th><td>${esc(emp.name)}</td><th>${esc(t("stmtBadgeNo"))}</th><td class="n">${esc(fmtNum(emp.id))}</td></tr>
      <tr><th>${esc(t("stmtContract"))}</th><td>${esc(emp.contractType || "—")}</td>${isPermanent(emp) ? "" : `<th>${esc(t("stmtRenewal"))}</th><td class="n">${esc(emp.renewalDate ? fmtDate(emp.renewalDate) : "—")}</td>`}</tr>
    </table>
    <h2>${esc(t("stmtTypesTitle"))}</h2>
    <table class="sh-table">
      <thead><tr><th>${esc(t("stmtType"))}</th><th>${esc(t("stmtEntitled"))}</th><th>${esc(t("stmtUsed"))}</th><th>${esc(t("stmtRemaining"))}</th></tr></thead>
      <tbody>${types}</tbody>
    </table>
    <h2>${esc(t("stmtMovesTitle"))} <small>(${esc(t("stmtTaken"))}: <span class="n">${esc(fmtNum(row.taken || 0))}</span>)</small></h2>
    <table class="sh-table sh-moves">
      <thead><tr><th>${esc(t("stmtWhen"))}</th><th>${esc(t("stmtType"))}</th><th>${esc(t("stmtDays"))}</th><th>${esc(t("stmtUsed"))}</th><th>${esc(t("stmtCause"))}</th><th>${esc(t("stmtBy"))}</th><th>${esc(t("stmtNote"))}</th></tr></thead>
      <tbody>${moveRows}</tbody>
    </table>
    <footer class="sh-foot"><span>${esc(t("stmtPrinted"))} ${esc(printed)}</span><span>${esc(t("appName"))} — ${esc(t("orgShort"))}</span></footer>
  </div>`;
  setTimeout(() => window.print(), 80);
}

/* --------------------------------------------------------------- لوحة اليوم والمسؤولون */
/* نموذج داخل الصفحة بدل نافذة المتصفح: الحفظ والإلغاء في مكانهما */
function inlineForm(host, opts) {
  if (!host) return;
  // autocapitalize/autocorrect/spellcheck مقفولين: الموبايل كان بيحوّل أول حرف كابيتال
  // والكود اتخزن بالحرف الكبير، فصاحب الكود ما قدرش يدخل بيه بعد كده
  const fields = (opts.fields || []).map((f, i) =>
    `<input class="inline-input" data-f="${i}" type="${f.type || "text"}" value="${esc(f.value || "")}" placeholder="${esc(f.placeholder || "")}"${f.dir ? ` dir="${f.dir}"` : ""}${f.inputmode ? ` inputmode="${f.inputmode}"` : ""} autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" aria-label="${esc(f.label || "")}" />`).join("");
  host.innerHTML = `<div class="inline-form">
    ${opts.label ? `<p class="inline-label">${esc(opts.label)}</p>` : ""}
    <div class="inline-fields">${fields}</div>
    ${opts.hint ? `<p class="inline-hint">${esc(opts.hint)}</p>` : ""}
    <div class="inline-actions">
      <button class="btn btn-sm btn-primary" data-inline="ok" type="button">${esc(t("saveBtn"))}</button>
      <button class="btn btn-sm btn-ghost" data-inline="cancel" type="button">${esc(t("cancel"))}</button>
    </div>
  </div>`;
  const inputs = Array.from(host.querySelectorAll(".inline-input"));
  const finish = (ok) => {
    const values = inputs.map((el) => el.value.trim());
    host.innerHTML = "";
    if (ok) opts.onOk(values);
  };
  host.querySelector('[data-inline="ok"]').addEventListener("click", () => finish(true));
  host.querySelector('[data-inline="cancel"]').addEventListener("click", () => finish(false));
  inputs.forEach((el) => el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
  }));
  setTimeout(() => { if (inputs[0]) inputs[0].focus(); }, 40);
}

function renderBrief() {
  const box = $("adminBrief");
  if (!box) return;
  const act = state.activity || { present: [], absent: [], date: "" };
  const fails = state.log.filter((e) => e.action === "محاولة دخول فاشلة").slice(0, 6);
  const present = act.present || [];
  const absent = act.absent || [];
  const rows = present.length
    ? present.map((p) => `<li><span class="b-who">${esc(p.name)}</span><span class="b-id num">${esc(fmtNum(p.id))}</span><span class="b-count num">×${esc(fmtNum(p.count))}</span><span class="b-times num">${esc((p.times || []).join(" · "))}</span></li>`).join("")
    : `<li class="b-empty">${esc(t("briefNone"))}</li>`;
  const absentRows = absent.length
    ? absent.map((p) => `<span class="b-chip num">${esc(p.name)}</span>`).join("")
    : `<span class="b-chip">${esc(t("briefAbsentNone"))}</span>`;
  const failRows = fails.length
    ? fails.map((f) => `<li><span class="b-when num">${esc(f.at)}</span><span class="b-who">${esc(f.target)}</span><span class="b-when">${esc(f.details)}</span></li>`).join("")
    : `<li class="b-empty">${esc(t("failNone"))}</li>`;
  const freshCount = state.freshCount || 0;
  const auto = state.adminEmployees.filter((e) => !isPermanent(e) && typeof e.renewalInDays === "number" && e.renewalInDays >= 0 && e.renewalInDays <= 1);
  const autoHtml = auto.length
    ? `<div class="renew-auto">
        <p class="ra-title">${esc(t("renewAutoTitle"))} — ${esc(t(auto.every((e) => e.renewalInDays === 0) ? "renewAutoToday" : "renewAutoTomorrow"))}</p>
        <ul class="ra-list">${auto.map((e) => `<li><b>${esc(e.name)}</b><span class="num">${esc(e.id)}</span><span class="num">${esc(fmtDate(e.renewalDate))}</span></li>`).join("")}</ul>
        <p class="ra-note">${esc(t("renewAutoNote"))}</p>
      </div>`
    : "";
  box.innerHTML = `<div class="card brief">${autoHtml}
    <div class="card-head"><h2 class="card-title">${esc(t("briefTitle"))}</h2><p class="card-note num">${esc(act.date || "")}</p></div>
    <p class="card-note">${esc(t("briefSub"))}</p>
    <ul class="b-list">${rows}</ul>
    <p class="b-label">${esc(t("briefAbsent"))}</p>
    <p class="b-chips">${absentRows}</p>
    <p class="b-label">${esc(t("failTitle"))}</p>
    <ul class="b-list fails">${failRows}</ul>
    <p class="card-note feed-note" id="feedNote"></p>
  </div>`;
  if (freshCount) {
    const items = box.querySelectorAll(".b-list.fails li");
    for (let i = 0; i < Math.min(freshCount, items.length); i++) items[i].classList.add("is-new");
    setTimeout(() => { state.freshCount = 0; }, 4000);
  }
  const note = $("feedNote");
  if (note) note.textContent = t("feedLive");
}

function renderAdmins() {
  const box = $("adminsCard");
  if (!box) return;
  if (!state.admins.length) { box.innerHTML = ""; return; }
  const rows = state.admins.map((a) => `<li class="adm-row">
      <div class="adm-who"><b>${esc(a.name)}</b>
        ${a.primary ? `<span class="adm-chip primary">${esc(t("primaryChip"))}</span>` : ""}
        ${a.active ? "" : `<span class="adm-chip off">${esc(t("inactiveChip"))}</span>`}
      </div>
      ${(state.isPrimary || (state.me && state.me.name === a.name)) && a.biometric ? `<div class="adm-actions"><button class="btn btn-sm btn-ghost" data-adm="bio" data-name="${esc(a.name)}">${esc(t("admBioClearBtn"))}</button></div>` : ""}
      ${state.isPrimary ? `<div class="adm-actions">
        <button class="btn btn-sm btn-ghost" data-adm="code" data-name="${esc(a.name)}">${esc(t("adminCodeBtn"))}</button>
        ${a.primary ? "" : `<button class="btn btn-sm btn-ghost" data-adm="toggle" data-name="${esc(a.name)}" data-active="${a.active}">${esc(a.active ? t("disableAdmin") : t("enableAdmin"))}</button>`}
        ${a.primary ? "" : `<button class="btn btn-sm btn-ghost" data-adm="remove" data-name="${esc(a.name)}">${esc(t("removeAdmin"))}</button>`}
      </div>` : ""}
      <div class="inline-host" id="adm-inline-${esc(a.name)}"></div>
    </li>`).join("");
  box.innerHTML = `<div class="card">
    <div class="card-head"><h2 class="card-title">${esc(t("adminsTitle"))}</h2>
      ${state.isPrimary ? `<button class="btn btn-sm btn-ghost" id="addAdminBtn" type="button">${esc(t("addAdminBtn"))}</button>` : ""}</div>
    <p class="card-note">${esc(t("adminsNote"))}</p>
    <div class="inline-host" id="adminAddHost"></div>
    <ul class="adm-list">${rows}</ul>
  </div>`;
  const add = $("addAdminBtn");
  if (add) add.addEventListener("click", addAdminFlow);
  box.querySelectorAll("[data-adm]").forEach((btn) => btn.addEventListener("click", () => adminAdmAct(btn.getAttribute("data-adm"), btn.getAttribute("data-name"), btn.getAttribute("data-active") === "true")));
}

async function loadAdminSide() {
  // طلب واحد بدل أربعة: admin_boot بيرجع الموظفين والأدمنة والنشاط والسجل مع بعض
  try {
    const data = await api({ action: "admin_boot" });
    if (data && data.status === "ok") applyAdminBoot(data);
  } catch (err) {}
  renderAdmin();
  renderDiag();
  refreshMark("viewAdmin", false);
}

function adminResultText(data, okText) {
  if (data && data.status === "ok") return { kind: "ok", text: okText };
  const map = { code_taken: "errCodeTaken", name_taken: "errNameTaken", not_allowed: "errNotAllowed", primary_locked: "errPrimaryLocked", weak_password: "errWeak", weak_admin_code: "errWeakAdmin", negative: "errNegative" };
  return { kind: "error", text: t(map[data && data.status] || "errServer") };
}

async function addAdminFlow() {
  inlineForm($("adminAddHost"), {
    label: t("addAdminBtn"),
    hint: t("addAdminHint"),
    fields: [{ label: t("adminNameLabel"), placeholder: t("adminNameLabel") }, { label: t("adminCodeLabel"), placeholder: t("adminCodeLabel"), dir: "ltr" }],
    onOk: async (vals) => {
      const name = vals[0], code = vals[1];
      if (!name || !code) return;
      const data = await api({ action: "admin_add", adminCode: state.adminCode, name: name, code: code });
      const res = adminResultText(data, t("okAdminAdded"));
      alertBox("adminAlert", res.kind, res.text);
      await loadAdminSide();
    }
  });
}

async function adminAdmAct(kind, name, active) {
  if (kind === "bio") { await clearAdminBio(name); return; }
  if (kind === "code") {
    inlineForm($("adm-inline-" + name), {
      label: t("codeLabel", name),
      fields: [{ type: "text", dir: "ltr", placeholder: "••••", label: t("adminCodeLabel") }],
      onOk: async (vals) => {
        if (!vals[0]) return;
        if (String(vals[0]).trim().length < 6) { alertBox("adminAlert", "error", t("errWeakAdmin")); return; }
        const data = await api({ action: "admin_set_code", adminCode: state.adminCode, name: name, code: vals[0] });
        // لو المسؤول غيّر كوده هو بنفسه: الجلسة لازم تكمّل بالكود الجديد فورًا،
        // وإلا اللوحة تفضل تبعت القديم وكل نداء يفشل ويتحسب محاولة غلط
        if (data.status === "ok" && state.me && state.me.name === name) {
          state.adminCode = String(vals[0]).trim();
          saveAdminCode(state.adminCode);
        }
        const res = adminResultText(data, t("okAdminCode"));
        alertBox("adminAlert", res.kind, res.text);
        await loadAdminSide();
      }
    });
    return;
  } else if (kind === "toggle") {
    const data = await api({ action: "admin_disable", adminCode: state.adminCode, name: name, disabled: active });
    const res = adminResultText(data, active ? t("okAdminDisabled") : t("okAdminEnabled"));
    alertBox("adminAlert", res.kind, res.text);
  } else if (kind === "remove") {
    if (!window.confirm(t("removeAdmin") + ": " + name + "?")) return;
    const data = await api({ action: "admin_remove", adminCode: state.adminCode, name: name });
    const res = adminResultText(data, t("okAdminRemoved"));
    alertBox("adminAlert", res.kind, res.text);
  }
  await loadAdminSide();
}

async function refreshAdmin() {
  const data = await api({ action: "admin_list", adminCode: state.adminCode });
  state.adminEmployees = data.employees || [];
  renderAdmin();
  await loadAdminSide();
}

/* --------------------------------------------------------------- التنبيهات */
function toggleBell() {
  const due = state.adminEmployees.filter(renewSoon);
  const locked = state.adminEmployees.filter((e) => e.locked);
  if (!due.length && !locked.length) { alertBox("adminAlert", "info", t("bellEmpty")); return; }
  const parts = [];
  if (due.length) parts.push(`${t("bellTitle")}: ` + due.map((e) => `${e.name} — ${t("renewDue", e.renewalInDays)}`).join(" · "));
  if (locked.length) parts.push(`${t("bellLocked")}: ` + locked.map((e) => e.name).join(" · "));
  alertBox("adminAlert", due.length ? "warn" : "info", parts.join(" — "));
}


/* --------------------------------------------------------------- تنبيهات الهاتف */
const OS_APP_ID = "f59aa5fd-b2e0-4ccc-b761-94042d3057e9";
state.push = { status: "checking", subId: "", busy: false, error: "" };

function pushScope() { return new URL("./", location.href).pathname; }

function loadOneSignal() {
  if (window.__osLoad) return window.__osLoad;
  window.__osLoad = new Promise((resolve, reject) => {
    if (window.OneSignal && window.OneSignal.Notifications) { resolve(); return; }
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    const s = document.createElement("script");
    s.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("sdk"));
    document.head.appendChild(s);
  });
  return window.__osLoad;
}

function oneSignalReady() {
  return loadOneSignal().then(() => new Promise((resolve, reject) => {
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        if (!window.__osInit) {
          await OneSignal.init({
            appId: OS_APP_ID,
            serviceWorkerPath: pushScope() + "sw.js",
            serviceWorkerParam: { scope: pushScope() },
            notifyButton: { enable: false },
            welcomeNotification: { disable: true },
            promptOptions: { slidedown: { enabled: false } }
          });
          window.__osInit = true;
        }
        resolve(OneSignal);
      } catch (err) { reject(err); }
    });
  }));
}

async function savePushSub(id) {
  const data = await api({ action: "admin_push_sub", adminCode: state.adminCode, subId: id, ua: navigator.userAgent.slice(0, 60) });
  if (!data || data.status !== "ok") throw new Error("save");
}

/* أول اشتراك على جهاز بياخد وقت: بنسأل OneSignal عن المعرّف كل ثانية،
   وبنجرب optIn تاني لو ما جاش، بدل ما نستسلم بعد ثانية ونص. */
const PUSH_ID_WAIT_MS = 15000;
const PUSH_ID_ROUNDS = 2;
async function waitForPushId(os) {
  const sub = os.User.PushSubscription;
  let id = sub && sub.id;
  for (let round = 0; round < PUSH_ID_ROUNDS && !id; round++) {
    try { await sub.optIn(); } catch (err) {}
    const started = Date.now();
    while (!id && Date.now() - started < PUSH_ID_WAIT_MS) {
      await new Promise((r) => setTimeout(r, 1000));
      id = sub && sub.id;
    }
  }
  return id || "";
}

async function enablePush() {
  const p = state.push;
  if (p.busy) return;
  p.busy = true; p.error = ""; p.status = "working"; renderPush();
  try {
    const os = await oneSignalReady();
    const granted = await os.Notifications.requestPermission();
    if (!granted || Notification.permission !== "granted") { p.status = "blocked"; p.busy = false; renderPush(); return; }
    p.status = "waiting"; renderPush();
    const id = await waitForPushId(os);
    if (!id) { p.status = "noid"; p.busy = false; renderPush(); return; }
    p.subId = id;
    try { await savePushSub(id); }
    catch (err) { p.status = "unsaved"; p.busy = false; renderPush(); return; }
    p.status = "on"; p.busy = false; renderPush();
  } catch (err) {
    p.status = "error"; p.busy = false; renderPush();
  }
}

async function syncPush() {
  if (DEMO_ON) { state.push.status = "idle"; renderPush(); return; }
  const p = state.push;
  if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) { p.status = "unsupported"; renderPush(); return; }
  if (Notification.permission !== "granted") { p.status = Notification.permission === "denied" ? "blocked" : "off"; renderPush(); return; }
  try {
    const os = await oneSignalReady();
    const sub = os.User.PushSubscription;
    let id = sub.id;
    if (!id) { await sub.optIn(); await new Promise((r) => setTimeout(r, 1200)); id = sub.id; }
    if (id) { p.subId = id; p.status = "on"; await savePushSub(id); }
    else { p.status = "off"; }
  } catch (err) { p.status = "error"; }
  renderPush();
}

function renderPush() {
  const box = $("pushCard");
  if (!box) return;
  const p = state.push;
  // لسه مش عارفين حالة التنبيهات: ما نرسمش كارت بزر «تفعيل» وبعدين يختفي
  if (p.status === "idle" || p.status === "checking") { box.innerHTML = ""; return; }
  let line = t("pushNote");
  let btn = "";
  if (p.status === "on") line = t("pushOn") + (p.subId ? ` — ${esc(p.subId.slice(0, 8))}…` : "");
  else if (p.status === "blocked") line = t("pushBlocked");
  else if (p.status === "unsupported") line = t("pushUnsupported");
  else if (p.status === "error") line = t("pushErr");
  else if (p.status === "working") line = t("pushBusy");
  else if (p.status === "waiting") line = t("pushWaiting");
  else if (p.status === "noid") line = t("pushNoId");
  else if (p.status === "unsaved") line = t("pushSaveFail");
  if (p.status !== "on" && p.status !== "unsupported") {
    const retry = p.status === "blocked" || p.status === "error" || p.status === "noid" || p.status === "unsaved";
    const label = p.busy ? t("pushBusy") : (retry ? t("pushRetry") : t("pushEnable"));
    btn = `<button class="btn btn-sm" id="pushBtn" type="button" ${p.busy ? "disabled" : ""}>${esc(label)}</button>`;
  }
  box.innerHTML = `<div class="card">
    <div class="card-head"><h2 class="card-title">${esc(t("pushTitle"))}</h2>${btn}</div>
    <p class="card-note">${line}</p>
  </div>`;
  const b = $("pushBtn");
  if (b) b.addEventListener("click", enablePush);
}

/* --------------------------------------------------------------- التحديث الحيّ للوحة */
const FEED_MS = 60000;
let feedTimer = null;
function startFeed() {
  stopFeed();
  if (DEMO_ON) return;
  if (!state.adminCode) return;
  feedTimer = setInterval(feedTick, FEED_MS);
}
function stopFeed() {
  if (feedTimer) { clearInterval(feedTimer); feedTimer = null; }
}
async function feedTick() {
  if (!state.adminCode || document.hidden) return;
  try {
    // سؤال واحد رخيص أولاً: هل في تغيير من آخر مرة؟ لا نقرأ الجداول إلا لو في تغيير
    const ping = await api({ action: "admin_ping", adminCode: state.adminCode, rev: state.rev || "" });
    if (!ping || ping.status !== "ok") return;
    if (!ping.changed) return;
    state.rev = ping.rev;
    const [act, log] = await Promise.all([
      api({ action: "admin_activity", adminCode: state.adminCode }),
      api({ action: "admin_log", adminCode: state.adminCode })
    ]);
    let changed = false;
    if (act && act.status === "ok") {
      const sig = JSON.stringify(act);
      if (sig !== state.activitySig) { state.activitySig = sig; state.activity = act; changed = true; }
    }
    if (log && log.status === "ok") {
      const incoming = log.entries || [];
      const known = new Set(state.log.map((e) => e.at + "|" + e.who + "|" + e.action + "|" + e.target));
      const fresh = incoming.filter((e) => !known.has(e.at + "|" + e.who + "|" + e.action + "|" + e.target));
      state.log = incoming;
      if (fresh.length) { state.freshCount = fresh.length; changed = true; }
    }
    if (!changed) return;
    renderAdmin();
    audio.play();
  } catch (err) {}
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopFeed();
  else if (state.adminCode && !$("viewAdmin").classList.contains("hidden")) { startFeed(); feedTick(); }
});

/* --------------------------------------------------------------- التشغيل */
function bind() {
  $("loginForm").addEventListener("submit", doLogin);
  if ($("bioLogin")) $("bioLogin").addEventListener("click", doBioLogin);
  $("loginCancel").addEventListener("click", () => { exitFirstEntry(); alertBox("loginAlert", null); $("identifier").value = ""; $("identifier").readOnly = false; });
  $("toAdmin").addEventListener("click", () => { alertBox("adminLoginAlert", null); showView("viewAdminLogin"); });
  $("adminBack").addEventListener("click", () => showView("viewLogin"));
  $("adminLoginForm").addEventListener("submit", doAdminLogin);
  // أول ما يكتب أو يمسح حرف، الرسالة القديمة تتشال
  if ($("adminPass")) $("adminPass").addEventListener("input", () => alertBox("adminLoginAlert", null));
  if ($("adminBioLogin")) $("adminBioLogin").addEventListener("click", doAdminBioLogin);
  $("btnTheme").addEventListener("click", () => { state.theme = state.theme === "dark" ? "light" : "dark"; applyTheme(); });
  $("btnLang").addEventListener("click", () => { state.lang = state.lang === "ar" ? "en" : "ar"; applyLang(); });
  $("btnLogout").addEventListener("click", () => {
    state.employee = null; state.adminEmployees = []; state.openPerson = null; state.adminCode = ""; state.push = { status: "checking", subId: "", busy: false, error: "" };
    state.changes = null; state.noticeDismissed = false; alertBox("changeNotice", null); $("changeNotice").innerHTML = "";
    saveAdminCode(""); state.adminToken = ""; state.me = null; stopFeed(); state.admins = []; state.activity = null; state.log = []; state.isPrimary = false;
    try { Object.keys(localStorage).filter((k) => k.indexOf("ml:") === 0).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    $("lockupTitle").textContent = t("appName"); $("lockupMeta").innerHTML = "";
    const wOut = $("welcomeLine"); if (wOut) { wOut.innerHTML = ""; wOut.classList.add("hidden"); }
    const ebOut = document.querySelector("#lockup .eyebrow"); if (ebOut) ebOut.classList.remove("hidden");
    alertBox("employeeAlert", null); alertBox("adminAlert", null);
    showView("viewLogin");
  });
  $("btnBell").addEventListener("click", toggleBell);
  $("adminSearch").addEventListener("input", (e) => { state.query = e.target.value; renderAdmin(); });
  $("chipAll").addEventListener("click", () => { state.filter = "all"; renderAdmin(); });
  $("chipRenew").addEventListener("click", () => { state.filter = "renew"; renderAdmin(); });
  $("chipSort").addEventListener("click", () => { state.sortLow = !state.sortLow; renderAdmin(); });
  $("adminList").addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el) adminAct(el.getAttribute("data-act"), el.getAttribute("data-id"), el.getAttribute("data-i"), el.getAttribute("data-mode"));
  });
}
function installPrompt() {
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); deferred = e; $("installBar").classList.remove("hidden"); document.body.classList.add("has-install");
  });
  $("installBtn").addEventListener("click", async () => {
    if (!deferred) return;
    $("installBar").classList.add("hidden");
    document.body.classList.remove("has-install");
    deferred.prompt(); await deferred.userChoice; deferred = null;
  });
  $("installClose").addEventListener("click", () => { $("installBar").classList.add("hidden"); document.body.classList.remove("has-install"); });
  if (window.matchMedia("(display-mode: standalone)").matches) $("installBar").classList.add("hidden");
}
applyTheme();
applyLang();
bind();
showBioLoginButton();
(function focusFirstField() {
  try {
    if (!state.employee && !state.adminCode && document.getElementById("identifier")) {
      setTimeout(() => { const el = $("identifier"); if (el && !el.readOnly) el.focus(); }, 300);
    }
  } catch (e) {}
})();
installPrompt();
if (DEMO_ON && window.ML_DEMO && window.ML_DEMO.init) window.ML_DEMO.init();
// لا إعادة إرسال تلقائية لكود محفوظ بعد الريفريش
if ("serviceWorker" in navigator && !DEMO_ON && !location.pathname.includes("/preview/")) window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));

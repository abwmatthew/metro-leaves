/* ---------------------------------------------------------------
   وضع العرض — demo.js
   نسخة كاملة من التطبيق ببيانات مخترعة، من غير أي اتصال بالخادم
   ولا بالشيت الحقيقي: كل الردود بتيجي من هنا.
   الملف بيتحمّل دايماً، وشغّال بس لما الصفحة تتفتح بـ ?demo=1
   (index.html بيحط ML_DEMO.on والكلاس demo-mode قبل أي حاجة ترسم).
   --------------------------------------------------------------- */
(function () {
  const D = (window.ML_DEMO = window.ML_DEMO || {});
  if (!D.on) return;

  const COMPANY = "شركة النيل للتوريدات";
  const ADMIN = "جورج عياد";
  const NOTE_CAUSE = "ملاحظة";
  const BACKFILL_CAUSE = "سجل سابق";

  /* ------------------------------------------------------------ تواريخ */
  const pad2 = (n) => String(n).padStart(2, "0");
  const isoOf = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  const monthOf = (d) => isoOf(d).slice(0, 7);
  const stampOf = (d, hh, mm) => isoOf(d).replace(/-/g, "/") + " " + pad2(hh) + ":" + pad2(mm);
  const nowStamp = () => { const d = new Date(); return stampOf(d, d.getHours(), d.getMinutes()); };
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  const ahead = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

  /* ------------------------------------------------------------ الموظفون
     أسماء وأرقام مخترعة بالكامل. أرقام الموبايل كلها أصفار في النص
     عشان تبان بوضوح إنها مش أرقام حقيقية. */
  const PEOPLE = [
    { id: "1042", name: "أحمد سمير عبد الله", title: "أخصائي شؤون إدارية", mobile: "01000000042",
      contract: "عقد سنوي", renewalIn: 74, previous: 5, deducted: 0, badge: "", badgeColor: "",
      leaves: [["اعتيادى", 21, 9, 12], ["عارضه", 7, 3, 4]] },
    { id: "1087", name: "منى إبراهيم حسن", title: "محاسب", mobile: "01100000087",
      contract: "عقد سنوي", renewalIn: 180, previous: 2, deducted: 0, badge: "متميز", badgeColor: "ذهبي",
      leaves: [["اعتيادى", 21, 12, 9], ["عارضه", 7, 2, 5]] },
    { id: "1103", name: "محمود عبد الرحمن سيد", title: "فني صيانة", mobile: "01200000103",
      contract: "عقد سنوي", renewalIn: 55, previous: 0, deducted: 1, badge: "", badgeColor: "",
      leaves: [["اعتيادى", 21, 19, 2], ["عارضه", 7, 6, 1]] },
    { id: "1120", name: "سارة يوسف كامل", title: "منسق تدريب", mobile: "01500000120",
      contract: "عقد سنوي", renewalIn: 12, previous: 0, deducted: 0, badge: "", badgeColor: "",
      leaves: [["اعتيادى", 21, 0, 21], ["عارضه", 7, 0, 7]] },
    { id: "1156", name: "خالد مصطفى عيد", title: "سائق", mobile: "01000000156",
      contract: "عمالة دائمة", renewalIn: null, previous: 3, deducted: 0, badge: "", badgeColor: "",
      leaves: [["اعتيادى", 18, 6, 12], ["عارضه", 7, 1, 6]] },
    { id: "1174", name: "هدى عبد العظيم فؤاد", title: "أخصائي موارد بشرية", mobile: "01100000174",
      contract: "عقد سنوي", renewalIn: 210, previous: 0, deducted: 0, badge: "", badgeColor: "",
      leaves: [["اعتيادى", 21, 3, 18], ["عارضه", 7, 4, 3]] }
  ];

  const employees = PEOPLE.map((p) => ({
    id: p.id,
    name: p.name,
    mobile: p.mobile,
    lastUpdated: "",
    renewalDate: p.renewalIn == null ? "" : isoOf(ahead(p.renewalIn)),
    renewalInDays: p.renewalIn,
    previousBalance: p.previous,
    deducted: p.deducted,
    contractType: p.contract,
    title: p.title,
    badge: p.badge,
    badgeColor: p.badgeColor,
    leaves: p.leaves.map((l) => ({ type: l[0], total: l[1], used: l[2], remaining: l[3] })),
    blocked: false,
    hasPassword: true,
    hasBiometric: true,
    locked: false
  }));

  const byId = (id) => employees.find((e) => e.id === String(id == null ? "" : id).replace(/[^0-9]/g, "")) || null;
  const person = (id) => byId(id) || { id: String(id), name: "" };

  /* ------------------------------------------------------------ الحركة والسجل */
  const moves = [];
  function pushMove(id, type, days, used, cause, when, note) {
    const p = person(id);
    moves.push({
      month: monthOf(when), at: stampOf(when, when.getHours(), when.getMinutes()),
      id: p.id, name: p.name, type: type, days: days, used: used, cause: cause,
      by: ADMIN, note: note || ""
    });
  }
  const at = (d, hh, mm) => { const x = new Date(d.getTime()); x.setHours(hh, mm, 0, 0); return x; };

  // الشهر الحالي
  pushMove("1042", "اعتيادى", 1, 1, "خصم أيام", at(new Date(), 9, 12), "");
  pushMove("1087", "اعتيادى", 3, 3, "خصم أيام", at(ago(4), 11, 20), "");
  pushMove("1103", "اعتيادى", 4, 4, "خصم أيام", at(ago(6), 8, 5), "");
  pushMove("1174", "مرضى", 2, 2, NOTE_CAUSE, at(ago(3), 10, 40), "إخطار طبي");
  pushMove("1156", "اعتيادى", 1, 1, "خصم أيام", at(ago(9), 14, 2), "");
  pushMove("1174", "عارضه", 3, 3, "خصم أيام", at(ago(11), 9, 30), "");
  pushMove("1087", "عارضه", 1, 1, "خصم أيام", at(ago(2), 12, 15), "");
  pushMove("1103", "عارضه", 2, 2, "خصم أيام", at(ago(1), 7, 45), "");
  // الشهر اللي فات واللي قبله
  pushMove("1042", "اعتيادى", 5, 5, "خصم أيام", at(ago(24), 9, 10), "");
  pushMove("1087", "اعتيادى", 2, 2, "خصم أيام", at(ago(31), 10, 25), "");
  pushMove("1103", "اعتيادى", 6, 6, "خصم أيام", at(ago(38), 8, 0), "");
  pushMove("1120", "اعتيادى", 4, 4, "خصم أيام", at(ago(45), 13, 10), "");
  pushMove("1042", "اعتيادى", 3, 3, "خصم أيام", at(ago(62), 9, 55), "");
  pushMove("1174", "عارضه", 2, 2, "خصم أيام", at(ago(70), 11, 5), "");

  const log = [];
  function addLog(who, action, target, details, when) {
    log.unshift({ at: when || nowStamp(), who: who || ADMIN, action: action, target: target || "", details: details || "" });
  }
  addLog(ADMIN, "خصم أيام", "أحمد سمير عبد الله (1042)", "اعتيادى: 21/8/13 ← 21/9/12", stampOf(at(new Date(), 9, 12), 9, 12));
  addLog(ADMIN, "تسجيل ملاحظة", "هدى عبد العظيم فؤاد (1174)", "مرضى: 2 - إخطار طبي", stampOf(at(ago(3), 10, 40), 10, 40));
  addLog(ADMIN, "محاولة دخول فاشلة", "أحمد سمير عبد الله (1042)", "رقم سري غلط", stampOf(at(ago(1), 22, 18), 22, 18));
  addLog(ADMIN, "إضافة أيام", "محمود عبد الرحمن سيد (1103)", "اعتيادى: 21/19/2 ← 21/15/6", stampOf(at(ago(6), 8, 6), 8, 6));

  /* ------------------------------------------------------------ ردود الخادم */
  function monthPayload(month) {
    const m = /^[0-9]{4}-[0-9]{2}$/.test(String(month || "")) ? String(month) : monthOf(new Date());
    const months = {};
    const map = {};
    const order = [];
    moves.forEach((mv) => {
      months[mv.month] = true;
      if (mv.month !== m) return;
      if (!map[mv.id]) { map[mv.id] = { id: mv.id, name: mv.name, types: [], taken: 0, recorded: 0, notes: [], moves: [] }; order.push(mv.id); }
      const row = map[mv.id];
      row.moves.push({ at: mv.at, type: mv.type, days: mv.days, used: mv.used, cause: mv.cause, by: mv.by, note: mv.note });
      if (mv.cause === NOTE_CAUSE) {
        row.notes.push({ type: mv.type, days: mv.days, note: mv.note });
      } else {
        let hit = row.types.find((x) => x.type === mv.type);
        if (!hit) { hit = { type: mv.type, days: 0, recorded: 0 }; row.types.push(hit); }
        if (mv.cause === BACKFILL_CAUSE) { hit.recorded += mv.used; row.recorded += mv.used; }
        else { hit.days += mv.used; }
        row.taken += mv.used;
      }
    });
    employees.forEach((p) => {
      if (!map[p.id]) { map[p.id] = { id: p.id, name: p.name, types: [], taken: 0, recorded: 0, notes: [], moves: [] }; order.push(p.id); }
    });
    const list = order.map((id) => map[id]);
    list.sort((a, b) => (b.taken - a.taken) || String(a.name).localeCompare(String(b.name), "ar"));
    const keys = Object.keys(months).sort().reverse();
    if (keys.indexOf(m) < 0) keys.unshift(m);
    return { month: m, months: keys, employees: list };
  }

  const ACTIVITY = [
    { id: "1042", name: "أحمد سمير عبد الله", count: 2, times: ["09:12", "13:04"] },
    { id: "1087", name: "منى إبراهيم حسن", count: 1, times: ["08:47"] },
    { id: "1103", name: "محمود عبد الرحمن سيد", count: 1, times: ["07:38"] }
  ];
  function activity() {
    const present = ACTIVITY.filter((a) => byId(a.id)).map((a) => ({ id: a.id, name: a.name, count: a.count, times: a.times.slice() }));
    const absent = employees.filter((e) => !present.some((p) => p.id === e.id)).map((e) => ({ id: e.id, name: e.name }));
    return { date: isoOf(new Date()).replace(/-/g, "/"), present: present, absent: absent };
  }

  function boot() {
    return {
      status: "ok",
      employees: employees,
      admins: [{ name: ADMIN, active: true, primary: true, added: "", biometric: true }],
      me: { name: ADMIN, primary: true },
      activity: activity(),
      log: log.slice(0, 25),
      autoRenew: null,
      month: monthPayload(monthOf(new Date()))
    };
  }

  // الموظف اللي بيدخل في العرض: عنده تغيير النهاردة، فكارت «اتغيّر رصيدك» بيظهر
  const CHANGES = {
    "1042": { leaves: [{ type: "اعتيادى", fields: [{ field: "remaining", from: "13", to: "12" }] }] }
  };

  function adjust(p) {
    const emp = byId(p.id);
    if (!emp) return { status: "not_found" };
    const lv = emp.leaves[Number(p.typeIndex)];
    if (!lv) return { status: "bad_type" };
    const amount = Number(String(p.days == null ? "" : p.days).replace(/[^0-9-]/g, ""));
    if (isNaN(amount)) return { status: "bad_days" };
    const total = Number(lv.total);
    const remaining = Number(lv.remaining);
    const beforeUsed = total - remaining;
    let nextTotal = total;
    let nextRemaining;
    if (p.mode === "set") nextRemaining = amount;
    else if (p.mode === "add") { nextTotal = total + amount; nextRemaining = remaining + amount; }
    else nextRemaining = remaining + amount;
    const nextUsed = nextTotal - nextRemaining;
    if (nextRemaining < 0 || nextTotal < 0 || nextUsed < 0) return { status: "negative" };
    lv.total = nextTotal; lv.used = nextUsed; lv.remaining = nextRemaining;
    const cause = p.mode === "set" ? "ضبط الرصيد" : (p.mode === "add" ? "منح أيام" : "خصم أيام");
    pushMove(emp.id, lv.type, nextRemaining - remaining, nextUsed - beforeUsed, cause, new Date(), "");
    addLog(ADMIN, p.mode === "set" ? "ضبط الرصيد" : (p.mode === "add" ? "إضافة أيام" : "خصم أيام"),
      emp.name + " (" + emp.id + ")", lv.type + ": " + total + "/" + beforeUsed + "/" + remaining + " ← " + nextTotal + "/" + nextUsed + "/" + nextRemaining);
    return { status: "ok", cell: nextTotal + "/" + nextUsed + "/" + nextRemaining, before: total + "/" + beforeUsed + "/" + remaining };
  }

  D.api = function (payload) {
    const p = payload || {};
    const action = String(p.action || "");
    const ok = (o) => Object.assign({ status: "ok" }, o || {});
    switch (action) {
      case "login": {
        const key = String(p.id == null ? "" : p.id).replace(/[^0-9]/g, "");
        const emp = byId(key) || employees.find((e) => e.mobile === key);
        if (!emp) return { status: "not_found" };
        return ok({ token: "demo", employee: emp, changes: CHANGES[emp.id] || null });
      }
      case "set_password":
        return ok({ token: "demo", employee: byId(p.id) || employees[0] });
      case "admin_boot":
        return boot();
      case "admin_list":
        return ok({ employees: employees });
      case "admin_month":
        return ok(monthPayload(p.month));
      case "admin_ping":
        return ok({ changed: false, rev: "demo" });
      case "admin_activity":
        return ok(activity());
      case "admin_log":
        return ok({ entries: log.slice(0, 25) });
      case "admin_adjust":
        return adjust(p);
      case "admin_note": {
        const emp = byId(p.id);
        if (!emp) return { status: "not_found" };
        const n = Number(String(p.days || "").replace(/[^0-9]/g, ""));
        if (!n) return { status: "bad_days" };
        pushMove(emp.id, "مرضى", n, n, NOTE_CAUSE, new Date(), "");
        addLog(ADMIN, "تسجيل ملاحظة", emp.name + " (" + emp.id + ")", "مرضى: " + n);
        return ok({ month: p.month, days: n });
      }
      case "admin_backfill": {
        const emp = byId(p.id);
        if (!emp) return { status: "not_found" };
        const n = Number(String(p.days || "").replace(/[^0-9]/g, ""));
        if (!n) return { status: "bad_days" };
        const m = /^[0-9]{4}-[0-9]{2}$/.test(String(p.month || "")) ? String(p.month) : monthOf(new Date());
        const when = new Date(m + "-15T10:00:00");
        pushMove(emp.id, String(p.type || "إجازة"), n, n, BACKFILL_CAUSE, when, p.note || "");
        addLog(ADMIN, "تسجيل سابق", emp.name + " (" + emp.id + ")", m + ": " + p.type + " " + n + (p.note ? " - " + p.note : ""));
        return ok({ month: m, days: n, type: p.type });
      }
      case "admin_block": {
        const emp = byId(p.id);
        if (emp) emp.blocked = !!p.blocked;
        return ok({});
      }
      case "admin_unlock": {
        const emp = byId(p.id);
        if (emp) emp.locked = false;
        return ok({});
      }
      case "admin_archive": {
        const i = employees.findIndex((e) => e.id === String(p.id));
        if (i >= 0) employees.splice(i, 1);
        return ok({});
      }
      case "admin_set_password": {
        const emp = byId(p.id);
        if (emp) emp.hasPassword = !!(p.newPassword && String(p.newPassword).trim());
        return ok({});
      }
      case "admin_set_mobile": {
        const emp = byId(p.id);
        if (emp) emp.mobile = String(p.newMobile || "").replace(/[^0-9]/g, "");
        return ok({});
      }
      case "admin_clear_biometric": {
        const emp = byId(p.id);
        if (emp) emp.hasBiometric = false;
        return ok({});
      }
      case "admin_add":
      case "admin_set_code":
      case "admin_disable":
      case "admin_remove":
      case "admin_push_sub":
      case "emp_push_sub":
        return ok({});
      // مسارات البصمة ما بتتنفّذش في العرض (بنحاكيها في الشاشة)، لكن لو
      // أي حد ناداها بنرد رد آمن بدل ما نروح للشبكة
      case "wa_begin":
      case "admin_wa_begin":
        return { status: "no_biometric" };
      default:
        return ok({});
    }
  };

  /* ------------------------------------------------------------ نصوص الهيدر */
  function neutralStrings() {
    Object.assign(I18N.ar, {
      org: COMPANY,
      orgShort: COMPANY,
      orgTiny: "النيل للتوريدات",
      orgSub: "إدارة الموارد البشرية",
      foot: COMPANY + " · نظام الاستعلام الذاتي"
    });
    Object.assign(I18N.en, {
      org: "Nile Supplies Co.",
      orgShort: "Nile Supplies Co.",
      orgTiny: "Nile Supplies",
      orgSub: "Human Resources",
      foot: "Nile Supplies Co. · Self-service"
    });
    document.title = "رصيد الإجازات — " + COMPANY;
    try { applyLang(); } catch (e) {}
    document.querySelectorAll(".brandmark img").forEach((el) => el.remove());
    const credit = document.querySelector(".copyright");
    if (credit) credit.remove();
  }

  /* ------------------------------------------------------------ شاشة البصمة */
  const PRINT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/>' +
    '<path d="M14 13.12c0 2.38 0 6.38-1 8.88"/>' +
    '<path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/>' +
    '<path d="M2 12a10 10 0 0 1 18-6"/>' +
    '<path d="M2 16h.01"/>' +
    '<path d="M21.8 16c.2-2 .131-5.354 0-6"/>' +
    '<path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/>' +
    '<path d="M8.65 22c.21-.66.45-1.32.57-2"/>' +
    '<path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';

function bioSheet(done) {
    const wrap = document.createElement("div");
    wrap.className = "demo-bio";
    wrap.innerHTML = '<div class="demo-bio-sheet">' +
      '<div class="demo-bio-print">' + PRINT_ICON + '</div>' +
      '<p class="demo-bio-title">بصمة الموبايل</p>' +
      '<p class="demo-bio-sub">المس مستشعر البصمة عشان تدخل</p>' +
      '<button class="demo-bio-cancel" type="button">إلغاء</button>' +
      '</div>';
    document.body.appendChild(wrap);
    let closed = false;
    // shut() بترجّع true لو الشاشة كانت لسه مفتوحة واتقفلت دلوقتي
    const shut = () => { if (closed) return false; closed = true; wrap.remove(); return true; };
    wrap.querySelector(".demo-bio-cancel").addEventListener("click", shut);
    wrap.addEventListener("click", (e) => { if (e.target === wrap) shut(); });
    setTimeout(() => {
      if (closed) return;
      wrap.querySelector(".demo-bio-print").classList.add("is-ok");
      wrap.querySelector(".demo-bio-title").textContent = "تم التحقق";
      wrap.querySelector(".demo-bio-sub").textContent = "أهلاً بيك";
      setTimeout(() => { if (shut()) done(); }, 600);
    }, 1600);
  }

  D.bioLogin = function () {
    alertBox("loginAlert", null);
    bioSheet(function () {
      const emp = byId("1042") || employees[0];
      state.token = "demo";
      enterEmployee(emp, null, CHANGES[emp.id] || null);
    });
  };

  D.adminBioLogin = function () {
    alertBox("adminLoginAlert", null);
    bioSheet(function () {
      state.adminCode = "demo";
      applyAdminBoot(boot());
      showView("viewAdmin");
      renderAdmin();
      startFeed();
      syncPush();
    });
  };

  /* ------------------------------------------------------------ كشف للعرض على الشاشة
     الشيت الحقيقي بيتطبع. في العرض بنعرضه على الشاشة بدل ما نفتح نافذة الطباعة،
     عشان يتصوّر من الموبايل من غير ما يخرج من التطبيق. */
  D.statementOverlay = function () {
    window.print = function () {};
    const orig = window.openStatement;
    if (typeof orig !== "function") return;
    window.openStatement = async function (emp) {
      await orig(emp);
      const area = document.getElementById("printArea");
      if (!area) return;
      // الكشف متصمّم على مقاس A4: بنصغّره بمقاس الشاشة عشان يبان كامل من غير سحب
      const sheet = area.querySelector(".sheet");
      if (sheet) sheet.style.width = "auto";
      if (!area.querySelector(".demo-stmt-close")) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "demo-stmt-close";
        btn.textContent = "إغلاق الكشف";
        btn.addEventListener("click", () => { area.innerHTML = ""; });
        area.appendChild(btn);
      }
      area.scrollTop = 0;
    };
  };

  /* ------------------------------------------------------------ التشغيل */
  // showView بتفضّي خانة كود المسؤول و enterEmployee بتفضّي خانة الرقم:
  // في العرض بنرجع نعبّيهم، عشان كل مشهد يتصوّر من غير كتابة
  function refillOnView() {
    const orig = window.showView;
    if (typeof orig !== "function") return;
    window.showView = function (name) {
      orig(name);
      if (name === "viewAdminLogin") {
        const el = document.getElementById("adminPass");
        if (el && !el.value) el.value = "123456";
      }
      if (name === "viewLogin") {
        const el = document.getElementById("identifier");
        if (el && !el.value) el.value = "1042";
      }
      // اسم الموظف ووظيفته وشارته بتفضل في الهيدر بعد الخروج للوحة: ننضّفها
      if (name !== "viewEmployee") {
        const role = document.getElementById("lockupRole");
        if (role) { role.textContent = ""; role.classList.add("hidden"); }
        const badge = document.getElementById("lockupBadge");
        if (badge) { badge.textContent = ""; badge.className = "badge-chip hidden"; }
      }
    };
  }

  D.init = function () {
    neutralStrings();
    refillOnView();
    const idEl = document.getElementById("identifier");
    if (idEl && !idEl.value) idEl.value = "1042";
    const adminEl = document.getElementById("adminPass");
    if (adminEl && !adminEl.value) adminEl.value = "123456";
    state.push.status = "idle";
    try { renderPush(); } catch (e) {}
    const bar = document.getElementById("installBar");
    if (bar) { bar.classList.add("hidden"); bar.style.display = "none"; }
    try { showBioLoginButton(); } catch (e) {}
    D.statementOverlay();
    const pill = document.createElement("div");
    pill.className = "demo-pill";
    pill.textContent = "وضع العرض";
    document.body.appendChild(pill);
  };
})();

/* 全系车型商务政策速览 · 页面逻辑（第二版）
 * 骨架套行情数据表：顶栏搜索 → 页签（全部车型 / 已选车型）→ 工具条 → 左侧阵营与品牌栏 + 数据表。
 * 读四份数据：policy-data.js（重点车型的详细条目、品牌级政策、出处、说明）；lineups.js（已有官网清单的品牌的全系车型、政策包）；
 * brands.js（主流品牌登记表：阵营、10 月销量）；data/autohome-lineups.json（其余品牌的在售车系，只用来搭骨架，标“待采集”）。
 * 排法：查得着的品牌在前、车型全部展开；查不着的在后、折叠成一段。阵营里的品牌、阵营本身都是这个顺序（orderAll）。
 * 页面上只放数据，不放说明。在总表里勾选车型，点“生成分享表”得到一张对比表：下载图片、导出 PDF、复制表格。
 * 内部版 / 对外版用同一份数据（对外版不露还没采集的品牌）；人工填写存在本机浏览器里，可以导出、导入备份。
 */
(function () {
  "use strict";

  var D = window.POLICY_DATA;
  /* 六类政策，列的次序就是这个：新购权益、再购权益（复购、增购）、好友推荐、金融方案、置换补贴、会员积分。
   * 好友推荐一类写清推荐人、被推荐人各得什么；推荐类的内容不再混进“再购权益”或“会员积分”。 */
  var TYPE_ORDER = ["new", "repurchase", "referral", "finance", "tradein", "points"];
  var NCols = TYPE_ORDER.length + 4;   /* 总表一共几列：勾选、车型、指导价 + 六类政策 + 级别；品牌行要盖满这一行 */
  var MANUAL_KEY = "pr-manual-v1";
  var UI_KEY = "pr-ui-v2";
  var COLS = '<colgroup><col style="width:44px"><col style="width:230px"><col style="width:104px"><col><col><col><col><col><col><col style="width:92px"></colgroup>';

  var state = {
    route: { view: "table", brand: "all", camp: "all", id: null },   // view: table 总表 | detail 车型详情
    tab: "all",            // all 全部车型 | sel 已选车型
    q: "",                 // 搜索词（小写、单空格分隔）
    only: false,           // 只看有政策的
    sortCol: null,         // 按哪个政策类别排序（点表头切换）：该类别有数据的品牌、车型排到最前面
    version: "internal",   // internal 内部版 | client 对外版
    manual: [],
    formOpen: null,
    editId: null,
    selected: [],          // 勾选的车型编号
    open: {},              // 左栏展开的品牌
    sheetTitle: "",
    fmt: "",               // 分享表版式：wide 横版对比表 | tall 竖版长图（空 = 还没定，打开时按屏幕宽窄取默认）
    stripFor: null,        // 品牌条上次对准的位置，变了才把它滚到可见处
    backScroll: 0
  };
  var loadFailed = false;   // data/autohome-lineups.json 没读到（比如直接双击打开网页时）
  var AH_URL = "https://car.autohome.com.cn/price/";

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch (e) { return null; }
  }
  function list(x) { return x ? (Array.isArray(x) ? x : [x]) : []; }
  function isClient() { return state.version === "client"; }
  function model(id) { for (var i = 0; i < D.models.length; i++) if (D.models[i].id === id) return D.models[i]; return null; }
  function brand(id) { for (var i = 0; i < D.brands.length; i++) if (D.brands[i].id === id) return D.brands[i]; return null; }
  function modelsOf(bid) { return D.models.filter(function (m) { return m.brand === bid; }); }
  function clone(p) { var q = {}; Object.keys(p).forEach(function (k) { q[k] = p[k]; }); return q; }
  function uniq(arr) { var seen = {}; return arr.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }); }
  function displayName(m) { return m.lineupName || m.name; }
  function isSel(m) { return state.selected.indexOf(m.id) >= 0; }
  function selectedModels() { return D.models.filter(function (m) { return isSel(m) && !(isClient() && m.pending); }); }
  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function lines(items) { return (items || []).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join(""); }

  /* ---------- 阵营、待采集、销量写法 ---------- */
  function camp(id) { for (var i = 0; i < (D.camps || []).length; i++) if (D.camps[i].id === id) return D.camps[i]; return null; }
  function brandsOfCamp(cid) { return D.brands.filter(function (b) { return b.camp === cid; }); }
  function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function salesText(n) { return n == null ? "—" : n >= 10000 ? (Math.round(n / 100) / 100) + " 万" : fmtNum(n); }

  /* ---------- 排法：查得着的在前，查不着的在后 ----------
   * 品牌分四档：0 有官网原文的政策；1 查到了一些，但只有经销商挂牌、媒体报道或待确认条目；2 还没开始查（待采集）；3 查过但都没有。
   * 阵营按它里面最好的档排，同档保持原来的次序；阵营里的品牌先按档、再按 10 月名次。
   * 查到了就自动排到前面去，所以人工填写以后要重排一次。 */
  function tier(b) {
    var ms = modelsOf(b.id), i, found = false, g;
    for (i = 0; i < ms.length; i++) {
      g = bucket(ms[i]);
      if (!/^(has|todo)$/.test(g)) continue;
      found = true;
      g = gradeOf(ms[i]);
      if (g === "A" || g === "AB") return 0;
    }
    return found ? 1 : b.pending ? 2 : 3;
  }
  function orderAll() {
    var t = {}, pos = {}, campIdx = {}, campBest = {};
    D.brands.forEach(function (b, i) { t[b.id] = b.tier = tier(b); pos[b.id] = i; });
    (D.camps || []).forEach(function (c, i) { campIdx[c.id] = i; campBest[c.id] = 9; });
    D.brands.forEach(function (b) { if (t[b.id] < campBest[b.camp]) campBest[b.camp] = t[b.id]; });
    D.brands.sort(function (x, y) {
      return campBest[x.camp] - campBest[y.camp] || campIdx[x.camp] - campIdx[y.camp] || t[x.id] - t[y.id] ||
        (x.rank || 999) - (y.rank || 999) || pos[x.id] - pos[y.id];
    });
    if (D.camps) D.camps.sort(function (a, b) { return campBest[a.id] - campBest[b.id] || campIdx[a.id] - campIdx[b.id]; });
  }

  var ICON = {
    chev: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"></path></svg>',
    ext: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h6.5V10M12.5 3.5 3.5 12.5"></path></svg>',
    /* 级别前面的小图标：A 实心勾、B 圆点、媒体报道 虚线圈、待确认 感叹号、待采集 空心圈、— 一短横 */
    gA: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"></circle><path d="M5.5 8.2l1.7 1.7 3.3-3.7"></path></svg>',
    gB: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.6"></circle><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"></circle></svg>',
    gM: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.2 2.2"><circle cx="8" cy="8" r="5.6"></circle></svg>',
    gT: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"></circle><path d="M8 4.9v3.7M8 11.1h.01"></path></svg>',
    gN: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 8h8"></path></svg>',
    gP: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.6"></circle></svg>'
  };

  /* ---------- 人工填写（只存在本机浏览器） ---------- */
  function validManual(r) { return r && typeof r.id === "string" && !!r.scope && !!r.target && !!D.types[r.type] && !!r.title && !!r.value; }
  function loadManual() {
    try {
      var s = localStorage.getItem(MANUAL_KEY), arr = s ? JSON.parse(s) : [];
      state.manual = Array.isArray(arr) ? arr.filter(validManual) : [];
    } catch (e) { state.manual = []; }
  }
  function saveManual() {
    try { localStorage.setItem(MANUAL_KEY, JSON.stringify(state.manual)); return true; } catch (e) { return false; }
  }
  /* 人工填写增、改、删、导入以后都走这里：先写回本机存储，再重排、重画。返回有没有存下来 */
  function manualChanged() { var ok = saveManual(); HAY = {}; orderAll(); renderAll(); return ok; }
  function toPolicy(r) {
    return {
      manual: true, id: r.id, type: r.type, title: r.title, value: r.value,
      status: D.status[r.status] ? r.status : "todo", when: r.when || "", brief: "",
      quote: r.note ? [r.note] : [], kind: r.sourceKind || "其他",
      grade: D.manualKinds[r.sourceKind] || "",
      sourceNote: r.sourceNote || "", url: r.url || "", createdAt: r.createdAt || ""
    };
  }
  function newId() {
    var base = "m" + Date.now().toString(36), id = base, n = 2;
    while (state.manual.some(function (r) { return r.id === id; })) id = base + "-" + n++;
    return id;
  }
  function manualFor(scope, target) {
    return state.manual.filter(function (r) { return r.scope === scope && r.target === target; }).map(toPolicy);
  }
  function today() {
    var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  /* ---------- 一款车的政策从哪来 ----------
   * 1. 车型自己的 policies；2. 政策包 bundles（同一套方案适用多个车型）；
   * 3. 品牌级政策 brandPolicies（按 applies 判断适不适用）；4. 人工填写（车型的、品牌的）。 */
  function appliesTo(p, m) {
    var a = p.applies;
    if (!a) return true;
    var toks = [m.id];
    if (m.imported) toks.push("imported");
    if (a.only && !a.only.some(function (t) { return toks.indexOf(t) >= 0; })) return false;
    if (a.exclude && a.exclude.some(function (t) { return toks.indexOf(t) >= 0; })) return false;
    return true;
  }
  /* 官网购车方案页的脚注里写着整个方案的有效期（collected.json 里奔驰车型的 validity，按官网车型页路径对上）。
   * 人工整理车型页时标了“车型页没有标有效期”的现行条目，拿它补上日期；置换客户的车辆保险支持另有起止日的，用那一个。人工已经写了日期的不动。 */
  var NODATE = "没有标有效期";
  function withValidity(m, q) {
    var v = m.validity, s;
    if (!v || !v.until || q.status !== "active" || q.when || String(q.brief || "").indexOf(NODATE) < 0) return q;
    s = (q.title || "") + (q.value || "");
    q.when = v.insurance && /置换/.test(s) && /保险/.test(s) ? v.insurance : v.until;
    q.brief = "";
    return q;
  }
  function bundlePolicies(m) {
    var out = [];
    (m.bundles || []).forEach(function (bid) {
      var b = D.bundles[bid];
      if (!b) return;
      b.policies.forEach(function (p) {
        var q = withValidity(m, clone(p));
        q.bundle = bid; q.bundleName = b.name;
        out.push(q);
      });
    });
    return out;
  }
  function brandPoliciesOf(m) {
    return ((D.brandPolicies || {})[m.brand] || []).filter(function (p) { return appliesTo(p, m); }).map(function (p) {
      var q = clone(p); q.brandLevel = true; return q;
    });
  }
  function brandManualOf(m) {
    return manualFor("brand", m.brand).map(function (p) { p.brandLevel = true; return p; });
  }
  function ownPolicies(m) { return m.policies.map(function (p) { return withValidity(m, clone(p)); }).concat(bundlePolicies(m), manualFor("model", m.id)); }
  function basePolicies(m) { return m.policies.map(function (p) { return withValidity(m, clone(p)); }).concat(bundlePolicies(m), brandPoliciesOf(m), brandManualOf(m)); }
  function policiesOf(m) { return ownPolicies(m).concat(brandPoliciesOf(m), brandManualOf(m)); }

  function noneLabel(m) { var L = (D.lineups || {})[m.brand] || {}; return (isClient() && L.noneLabelClient) || L.noneLabel || "官网未列"; }
  function noneWhy(m) { var L = (D.lineups || {})[m.brand] || {}; return (isClient() && L.noneWhyClient) || L.noneWhy || "公开渠道里没有查到这款车型的政策。"; }

  /* ---------- 级别 ----------
   * 沿用调研口径：A = 官方（官网、App、通函），B = 经销商或直营门店确认。取每条现行政策的值和原话的出处；
   * 只有媒体报道的记“媒体报道”；只有待确认条目的记“待确认”；什么都没有的记“—”。
   * 还没开始采集的品牌（pending）记“待采集”，和“官网没列”分开。 */
  var GRADE_LABEL = { A: "A", B: "B", AB: "A·B", media: "媒体报道", todo: "待确认", pending: "待采集", none: "—" };
  function gradeOf(m) {
    var pols = basePolicies(m).concat(manualFor("model", m.id));
    var act = pols.filter(function (p) { return p.status === "active"; }), a = false, b = false, media = false;
    if (!pols.length && m.pending) return "pending";
    if (!act.length) return pols.some(function (p) { return p.status === "todo"; }) ? "todo" : "none";
    act.forEach(function (p) {
      if (p.manual) { if (p.grade === "A") a = true; else if (p.grade === "B") b = true; else media = true; return; }
      [p.quoteSrc, p.src].forEach(function (id) {
        var s = id && D.sources[id];
        if (!s) return;
        if (s.grade === "A") a = true; else if (s.grade === "B") b = true; else media = true;
      });
    });
    if (a && b) return "AB";
    if (a) return "A";
    if (b) return "B";
    return "media";
  }
  function bucket(m) { var g = gradeOf(m); return /^(A|B|AB|media)$/.test(g) ? "has" : g; }
  var GRADE_ICON = { A: "gA", AB: "gA", B: "gB", media: "gM", todo: "gT", pending: "gP", none: "gN" };
  function gradeHtml(g) { return '<span class="g g-' + g + '">' + ICON[GRADE_ICON[g]] + (g === "none" ? "" : GRADE_LABEL[g]) + "</span>"; }

  /* ---------- 表里的格子 ----------
   * 最早盯的 7 个车型在数据里手写了一览（matrix）；其余车型按政策自动汇总（含适用的品牌级政策），每格取各条政策的简短说法。
   * 自动采集的条目里，质保、流量、救援这类 cell 是空串，不进格子（只在详情页里列），格子末尾用一句“另有 … 等 N 项权益”带过。
   * 人工填写的现行政策补进对应的格子里。 */
  var MX = {};
  /* 自动汇总的格子太长时（一款车几个版本各有一套权益），在最近的一个分号处截断，后面的去车型详情页看 */
  function capCell(s, n) {
    n = n || 84;
    if (s.length <= n) return s;
    var i = s.lastIndexOf("；", n);
    return (i > 24 ? s.slice(0, i) : s.slice(0, n - 1)) + "…";
  }
  function matrixOf(m) {
    if (m.matrix) return m;
    if (!MX[m.id]) {
      var pols = basePolicies(m).filter(function (p) { return p.status !== "ended"; }), mx = {}, todo = [];
      TYPE_ORDER.forEach(function (t) {
        var ls = pols.filter(function (p) { return p.type === t; }), cells = [], vals = [], live = false;
        ls.forEach(function (p) {
          if (p.status !== "active") return;
          live = true;
          var c = p.cell === undefined ? p.value : p.cell;
          if (!c) {                                                  /* 没写简短说法但内容是现成的（置换补贴 20,000 元这种）：留着当退路，不记成“待确认” */
            if (p.value && p.value !== "待确认") vals.push(p.value.length > 60 ? p.value.slice(0, 58) + "…" : p.value);
            return;
          }
          if (c.length > 60) c = c.slice(0, 58) + "…";
          cells.push(c);
        });
        if (cells.length) mx[t] = capCell(uniq(cells).join("；"));
        else if (t === "new" && m.perkNote && live) mx[t] = m.perkNote;
        else if (vals.length) mx[t] = capCell(uniq(vals).join("；"));
        else { mx[t] = ls.length ? "待确认" : "—"; if (ls.length) todo.push(t); }
      });
      if (m.perkNote && mx.new && mx.new !== m.perkNote) mx.new = capCell(mx.new + "；另有 " + m.perkNote);
      MX[m.id] = { matrix: mx, matrixTodo: todo };
    }
    return MX[m.id];
  }
  function cellsOf(m) {
    var mx = matrixOf(m), out = { cells: {}, todo: mx.matrixTodo.slice() }, man = manualFor("model", m.id).concat(brandManualOf(m));
    TYPE_ORDER.forEach(function (t) {
      var v = mx.matrix[t] || "—", parts = (v === "—" || v === "待确认") ? [] : v.split("；"), i;
      man.forEach(function (p) {
        if (p.type === t && p.status === "active") { var c = p.cell || p.value; if (parts.indexOf(c) < 0) parts.push(c); }
      });
      if (parts.length) { v = uniq(parts).join("；"); i = out.todo.indexOf(t); if (i >= 0) out.todo.splice(i, 1); }
      out.cells[t] = v;
    });
    return out;
  }

  /* ---------- 搜索 ---------- */
  var HAY = {};
  function hay(m) {
    if (!HAY[m.id]) {
      var parts = [displayName(m), m.name, m.short || "", m.group || "", m.price || "", m.level || "", m.energy || "", brand(m.brand).name, m.imported ? "进口" : ""];
      basePolicies(m).concat(manualFor("model", m.id)).forEach(function (p) {
        parts.push(p.title || "", p.value || "", p.cell || "", p.brief || "");
      });
      HAY[m.id] = norm(parts.join(" "));
    }
    return HAY[m.id];
  }
  function textMatch(m) { var h = hay(m); return state.q.split(" ").every(function (t) { return h.indexOf(t) >= 0; }); }
  function matches(m) {
    if (state.tab === "sel" && !isSel(m)) return false;
    if (state.route.brand !== "all" && m.brand !== state.route.brand) return false;
    if (state.route.camp !== "all" && brand(m.brand).camp !== state.route.camp) return false;
    if (state.only && (gradeOf(m) === "none" || gradeOf(m) === "pending")) return false;
    if (isClient() && m.pending) return false;      /* 对外版不露还没采集的品牌 */
    return !state.q || textMatch(m);
  }
  function listModels() { return D.models.filter(matches); }
  /* 按某个政策类别排序（点表头）：该类别有信息的品牌排前面（覆盖率高、核实过的多者优先），品牌内该类别有内容的车型也靠前。
   * 再点一次表头回到默认的品牌顺序。 */
  function catHas(m, t) {
    var c = String((cellsOf(m).cells[t] || "")).trim();
    return c && c !== "—" ? (c === "待确认" ? 1 : 2) : 0;
  }
  function catSortBrands(brands, ms, cat) {
    var t = cat || state.sortCol, stats = {};      /* cat：封面取某个类别排最前的品牌时用，不动当前的排序 */
    ms.forEach(function (m) {
      var s = stats[m.brand] = stats[m.brand] || { listed: 0, strong: 0, weak: 0, rank: 999 };
      s.listed++;
      var v = catHas(m, t);
      if (v === 2) s.strong++; else if (v === 1) s.weak++;
    });
    var b0 = {};
    D.brands.forEach(function (b, i) { b0[b.id] = i; });
    return brands.slice().sort(function (a, c) {
      var x = stats[a.id], y = stats[c.id];
      var ha = x && (x.strong + x.weak), hc = y && (y.strong + y.weak);
      if (!ha && !hc) return b0[a.id] - b0[c.id];              // 两家都没数据的保持默认顺序
      if (!hc) return -1;                                      // 有数据的排前面
      if (!ha) return 1;
      var da = x.strong / x.listed, dc = y.strong / y.listed;  // 核实过的覆盖率（“待确认”不算完整）
      if (da !== dc) return dc - da;
      var wa = ha / x.listed, wc = hc / y.listed;              // 连待确认一起算的覆盖率作次序
      if (wa !== wc) return wc - wa;
      if (x.strong !== y.strong) return y.strong - x.strong;   // 再比核实过的条数
      return (a.rank == null ? 999 : a.rank) - (c.rank == null ? 999 : c.rank);
    });
  }
  function catSortRows(rows) {
    var t = state.sortCol;
    return rows.slice().sort(function (a, c) { return catHas(c, t) - catHas(a, t); });
  }

  /* ---------- 写给内部的句子（对外版整句不显示） ---------- */
  var INTERNAL_WORDS = /门店确认|未回源核实|需补采|要盯|需在订车页|有防护|待采集|进不去|被拒/;
  function splitText(text) {
    if (!text) return { full: "", client: "" };
    var kept = text.split("。").filter(function (s) { return s && !INTERNAL_WORDS.test(s); }).join("。");
    var client = kept ? kept + "。" : "";
    if (client === text || client === text + "。") client = text;
    return { full: text, client: client };
  }
  function twoSpans(tag, cls, t) {
    var c = cls ? ' class="' + cls + '"' : "";
    if (t.client === t.full) return "<" + tag + c + ">" + esc(t.full) + "</" + tag + ">";
    var out = t.full ? "<" + tag + c + ' data-brief="full">' + esc(t.full) + "</" + tag + ">" : "";
    if (t.client) out += "<" + tag + c + ' data-brief="client">' + esc(t.client) + "</" + tag + ">";
    return out;
  }
  function para(text, cls) { return text ? '<p class="' + cls + '">' + twoSpans("span", "", splitText(text)) + "</p>" : ""; }

  /* ---------- 车型页顶上那个官网链接 ---------- */
  function officialOf(m) {
    if (m.official) return m.official;
    if (!m.url) return null;
    return { label: /autohome/.test(m.url) ? "汽车之家车系页" : "官方车型页", url: m.url };
  }

  /* ---------- 出处 ----------
   * 详情页不逐条摆原文和出处，只在页尾汇总成一行：官网按品牌写，其余归成“经销商挂牌 / 媒体报道 / 人工填写”。
   * 逐条的出处和原话仍然记在数据文件里；内部版把鼠标停在某一条上，能看到它各自是从哪抓的。 */
  var OFFICIAL = { nio: "蔚来官网", xpeng: "小鹏汽车官网", li: "理想汽车官网", tesla: "特斯拉中国官网", benz: "奔驰官网", audi: "奥迪官网",
    aito: "问界官网、华为商城鸿蒙智行专区", luxeed: "智界官网、华为商城鸿蒙智行专区", stelato: "享界官网、华为商城鸿蒙智行专区",
    shangjie: "尚界官网、华为商城鸿蒙智行专区" };
  var SRC_ORDER = ["官网", "经销商挂牌", "媒体报道", "人工填写"];
  function srcIds(p) { return p.manual ? [] : uniq([p.quoteSrc, p.src].concat(list(p.extraSrc)).filter(Boolean)); }
  function srcGroup(sid) {
    var s = sid && D.sources[sid];
    return !s ? "" : s.grade === "A" ? "官网" : s.grade === "B" ? "经销商挂牌" : "媒体报道";
  }
  function srcTitle(p) {
    if (isClient()) return "";
    if (p.manual) return "人工填写" + (p.sourceNote ? "：" + p.sourceNote : "");
    var names = srcIds(p).map(function (sid) {
      var s = D.sources[sid];
      return s ? esc(s.label) + (s.at ? "（" + esc(s.at) + "）" : "") : "";
    }).filter(Boolean);
    return names.length ? "出处：" + names.join("；") : "";
  }
  function sourceLine(pols, m) {
    var found = [];
    pols.forEach(function (p) {
      (p.manual ? ["人工填写"] : srcIds(p).map(srcGroup)).forEach(function (g) { if (g && found.indexOf(g) < 0) found.push(g); });
    });
    if (!found.length) return "";
    found.sort(function (a, b) { return SRC_ORDER.indexOf(a) - SRC_ORDER.indexOf(b); });
    return '<p class="srcsum">出处：' + found.map(function (g) {
      return "<b>" + esc(g === "官网" ? (OFFICIAL[m.brand] || brand(m.brand).name + "官网") : g) + "</b>";
    }).join("、") + "</p>";
  }

  /* ---------- 人工填写表单 ---------- */
  /* 内容框的示例：好友推荐一类要写成“推荐人 …；被推荐人 …”，别的类目照旧 */
  function valuePh(type) { return type === "referral" ? "如 推荐人 3,000 积分；被推荐人 1,000 积分" : "如 本品置换 10,000 元车款减免"; }
  function formHTML(scope, target, type) {
    var edit = null;
    state.manual.forEach(function (r) { if (r.id === state.editId) edit = r; });
    if (edit) { scope = edit.scope; target = edit.target; }
    function opt(obj, sel) {
      return Object.keys(obj).map(function (k) { return '<option value="' + esc(k) + '"' + (k === sel ? " selected" : "") + ">" + esc(obj[k]) + "</option>"; }).join("");
    }
    function v(k) { return edit ? (edit[k] || "") : ""; }
    var t = edit ? edit.type : (type && D.types[type] ? type : "");
    return '<form class="mform" data-internal-only data-scope="' + esc(scope) + '" data-target="' + esc(target) + '">' +
      '<label>政策类型<select name="type" required><option value="">请选择</option>' + opt(D.types, t) + "</select></label>" +
      '<label>状态<select name="status">' + opt(D.status, edit ? edit.status : "active") + "</select></label>" +
      '<label class="wide">标题<input name="title" required maxlength="40" value="' + esc(v("title")) + '" placeholder="如 置换补贴"></label>' +
      '<label class="wide">内容<input name="value" required maxlength="140" value="' + esc(v("value")) + '" placeholder="' + valuePh(t) + '"></label>' +
      '<label>有效期<input name="when" maxlength="60" value="' + esc(v("when")) + '" placeholder="如 2026-12-01 至 12-31"></label>' +
      '<label>来源类型<select name="sourceKind">' + opt(D.manualKinds, edit ? (edit.sourceKind || "门店确认") : "门店确认") + "</select></label>" +
      '<label class="wide">来源说明<input name="sourceNote" maxlength="80" value="' + esc(v("sourceNote")) + '" placeholder="如 北京某门店销售 12 月 5 日电话确认"></label>' +
      '<label class="wide">链接（可选）<input name="url" type="url" value="' + esc(v("url")) + '" placeholder="https://"></label>' +
      '<label class="wide">原文或备注<textarea name="note" rows="3" maxlength="400" placeholder="照抄对方原话，或写清谁、哪天、怎么确认的">' + esc(v("note")) + "</textarea></label>" +
      '<div class="fbtn"><button type="submit" class="btn btn-primary">' + (edit ? "保存修改" : "保存") + '</button><button type="button" class="btn" data-cancel>取消</button>' +
      '<span class="hint">只保存在本机浏览器，填完请在表格下方导出备份。</span></div></form>';
  }
  function manualZone(key) {
    var p = key.split("|");
    if (state.formOpen === key) return formHTML("model", p[1], p[2] === "any" ? "" : p[2]);
    return '<p class="addrow" data-internal-only><button type="button" class="btn btn-sm" data-form="' + esc(key) + '">＋ 人工补充一条</button></p>';
  }
  function onSubmit(form) {
    var f = form.elements, old = null;
    state.manual.forEach(function (r) { if (r.id === state.editId) old = r; });
    var rec = {
      id: old ? old.id : newId(),
      scope: form.getAttribute("data-scope"), target: form.getAttribute("data-target"),
      type: f.type.value, title: f.title.value.trim(), value: f.value.value.trim(), when: f.when.value.trim(),
      status: f.status.value, sourceKind: f.sourceKind.value, sourceNote: f.sourceNote.value.trim(),
      url: f.url.value.trim(), note: f.note.value.trim(),
      createdAt: old ? old.createdAt : today()
    };
    if (!validManual(rec)) { toast("请至少填上类型、标题和内容。"); return; }
    if (old) { var i = state.manual.indexOf(old); state.manual[i] = rec; } else state.manual.push(rec);
    var ok = saveManual();
    state.formOpen = null; state.editId = null;
    manualChanged();
    toast(ok ? "已保存到本机浏览器。记得在表格下方“导出备份”。" : "浏览器不允许本地存储，这条没有保存下来。");
  }
  function focusForm() {
    var f = $(".mform");
    if (!f) return;
    f.scrollIntoView({ block: "center" });
    var first = f.querySelector("select,input");
    if (first) first.focus();
  }
  function importFile(el) {
    var file = el.files && el.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var arr = [];
      try { var data = JSON.parse(reader.result); arr = Array.isArray(data) ? data : data.entries || []; } catch (err) { arr = []; }
      var add = 0;
      arr.filter(validManual).forEach(function (r) {
        var hit = null;
        state.manual.forEach(function (x) { if (x.id === r.id) hit = x; });
        if (hit) state.manual[state.manual.indexOf(hit)] = r; else { state.manual.push(r); add++; }
      });
      manualChanged();
      toast(arr.length ? "已导入 " + arr.length + " 条（其中新增 " + add + " 条）。" : "这个文件里没有可导入的内容。");
    };
    reader.readAsText(file);
    el.value = "";
  }

  /* ---------- 左栏：阵营 → 品牌 → 车型（顺序见 orderAll） ---------- */
  function renderTree() {
    var r = state.route, searching = !!state.q, html = "";
    /* 当前位置：详情页按这款车的品牌，其余按所选品牌；没选品牌时按所选阵营
     *（手机上那条横条只显示阵营，靠它标出位置） */
    var curB = r.view === "detail" ? model(r.id).brand : r.brand;
    var curC = curB !== "all" ? brand(curB).camp : r.camp;
    var hide = function (m) { return isClient() && m.pending; };
    /* 第一项是封面（总览），第二项进总表 */
    html += '<a class="t-all' + (r.view === "cover" ? " on" : "") + '" href="#/">总览</a>';
    html += '<a class="t-all' + (r.view === "table" && curB === "all" && curC === "all" ? " on" : "") + '" href="#/models">全部车型<span class="n">' +
      D.models.filter(function (m) { return !hide(m); }).length + "</span></a>";
    (D.camps || []).forEach(function (c) {
      var bs = brandsOfCamp(c.id).filter(function (b) { return modelsOf(b.id).some(function (m) { return !hide(m); }); });
      if (!bs.length) return;
      html += '<div class="t-camp"><a class="t-camp-name' + (curC === c.id ? " on" : "") + '" href="#/camp/' + c.id + '">' + esc(c.name) + '<span class="n">' + bs.length + "</span></a>";
      bs.forEach(function (b) {
        var ms = modelsOf(b.id).filter(function (m) { return !hide(m); }), selN = ms.filter(isSel).length;
        var vis = searching ? ms.filter(textMatch) : ms;
        var open = !!state.open[b.id] || searching;
        html += '<div class="t-brand"><div class="t-row' + (curB === b.id ? " on" : "") + '">';
        html += '<button type="button" class="caret" data-caret="' + b.id + '" aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "收起" : "展开") + esc(b.name) + '的车型">' + ICON.chev + "</button>";
        html += '<a href="#/brand/' + b.id + '"' + (curB === b.id ? ' class="on"' : "") + (b.pending ? ' title="待采集"' : "") + ">" +
          (b.pending ? '<span class="g g-pending">' + ICON.gP + "</span>" : "") + esc(b.name) +
          '<span class="n">' + (selN ? selN + "/" : "") + (searching ? vis.length : ms.length) + "</span></a></div>";
        html += '<div class="t-models"' + (open ? "" : " hidden") + ">";
        vis.forEach(function (m) {
          var g = gradeOf(m), cls = [];
          if (r.view === "detail" && r.id === m.id) cls.push("on");
          if (isSel(m)) cls.push("is-sel");
          html += '<a href="#/model/' + m.id + '" class="' + cls.join(" ") + '" title="' + esc(displayName(m)) + '"><span class="name">' + esc(displayName(m)) +
            '</span><span class="g' + (g === "todo" ? " g-todo" : "") + '">' + GRADE_LABEL[g] + "</span></a>";
        });
        if (!vis.length) html += '<p class="t-none">' + (searching ? "没有匹配的车型" : "暂无车型") + "</p>";
        html += "</div></div>";
      });
      html += "</div>";
    });
    var strip = $("#tree");
    strip.innerHTML = html;
    /* 手机上那条横条是横滑的：当前位置换到屏幕外时，把它滚到条子中间。只在位置变了时做，勾选车型时不去动它 */
    var key = curB !== "all" ? "b:" + curB : "c:" + curC;
    if (key !== state.stripFor && strip.scrollWidth > strip.clientWidth) {
      var acts = strip.querySelectorAll("a.on"), act = null;
      for (var i = acts.length - 1; i >= 0; i--) if (acts[i].offsetWidth) { act = acts[i]; break; }   /* 取看得见的那个（手机上品牌行是藏起来的） */
      if (act) strip.scrollLeft += act.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - act.offsetWidth) / 2;
    }
    state.stripFor = key;
  }

  /* ---------- 面板上半部：标题、页签与操作 ---------- */
  function renderHead() {
    var el = $("#panel-top");
    if (!el || state.route.view !== "table") return;
    var r = state.route, n = state.selected.length, onSel = state.tab === "sel", title, desc;
    var tot = D.models.filter(function (m) { return !(isClient() && m.pending); }).length;
    /* 标题下只写数量，不写说明（对外版只算露出来的品牌和车型） */
    var shown = D.brands.filter(function (b) { return modelsOf(b.id).some(function (m) { return !(isClient() && m.pending); }); });
    if (onSel) { title = "已选车型"; desc = n + " 款"; }
    else if (r.brand !== "all") { title = brand(r.brand).name; desc = "全系 " + modelsOf(r.brand).length + " 款在售车型"; }
    else if (r.camp !== "all") { title = camp(r.camp).name; desc = shown.filter(function (b) { return b.camp === r.camp; }).length + " 个品牌 · " + listModels().length + " 款车型"; }
    else { title = "全系车型"; desc = shown.length + " 个品牌 · " + tot + " 款车型"; }
    var html = '<div class="panel-head"><div><h2>' + esc(title) + '</h2><p class="desc">' + esc(desc) + "</p></div>" +
      '<button type="button" class="btn btn-primary" data-open-sheet' + (n ? "" : " disabled") + ">生成分享表" + (n ? "（" + n + "）" : "") + "</button></div>";
    html += '<div class="panel-bar"><div class="tabs" role="tablist" aria-label="车型范围">' +
      '<button type="button" role="tab" data-tab="all" aria-selected="' + (onSel ? "false" : "true") + '">全部车型</button>' +
      '<button type="button" role="tab" data-tab="sel" aria-selected="' + (onSel ? "true" : "false") + '"' + (n ? "" : " disabled") + '>已选车型<span class="n">' + n + "</span></button></div>";
    html += '<div class="bar-actions">' + (onSel && n ? '<button type="button" class="linkbtn" data-clear-sel>清除全部</button>' : "") +
      '<label class="opt"><input type="checkbox" id="only"' + (state.only ? " checked" : "") + ">只看有政策的</label>" +
      '<button type="button" class="btn" data-table-copy>复制表格</button></div></div>';
    el.innerHTML = html;
  }
  /* 手机上“生成分享表”在面板底栏（见 renderMain），勾选变化时要跟着改 */
  function syncShareBtns() {
    var n = state.selected.length;
    $$("[data-open-sheet]").forEach(function (b) { b.disabled = !n; b.textContent = "生成分享表" + (n ? "（" + n + "）" : ""); });
  }

  /* ---------- 数据表 ---------- */
  function capText(ms) {
    var head = state.tab === "sel" ? "已选 " + ms.length + " 款" : state.route.brand !== "all" ? brand(state.route.brand).name + " " + ms.length + " 款" : state.route.camp !== "all" ? camp(state.route.camp).name + " " + ms.length + " 款" : "找到 " + ms.length + " 款";
    var parts = [head];
    if (state.q) parts.push("搜索“" + state.q + "”");
    if (state.only) parts.push("只看有政策的");
    return esc(parts.join(" · "));
  }
  function bandHtml(b, rows) {
    var c = { has: 0, todo: 0, none: 0, pending: 0 }, all = modelsOf(b.id);
    all.forEach(function (m) { c[bucket(m)]++; });
    var on = rows.length && rows.every(isSel), some = rows.some(isSel);
    var meta = all.length + " 款";
    if (c.has) meta += " · 有政策 " + c.has;
    if (c.todo) meta += " · 待确认 " + c.todo;
    if (c.none) meta += " · 未列 " + c.none;
    if (b.pending && !isClient()) meta += " · 待采集";       // 对外版不露“还没开始采集”这类内部说法
    if (b.sales != null) meta += " · 10 月销量 " + salesText(b.sales);
    return '<tr class="band' + (b.pending ? " is-pending" : "") + '"><th colspan="' + NCols + '"><a class="b-name" href="#/brand/' + b.id + '">' + esc(b.name) + "</a>" +
      '<span class="b-meta">' + meta + "</span>" +
      '<label class="b-all"><input type="checkbox" class="sel-brand" data-bid="' + b.id + '"' + (on ? " checked" : "") + (some && !on ? ' data-indet="1"' : "") + ">全选</label></th></tr>";
  }
  function subLine(m) {
    var b = brand(m.brand), bits = [];
    if (b.groups && b.groups.length > 1 && m.group) bits.push(m.group);
    if (m.ah && m.level) bits.push(m.level);
    if (m.ah && m.energy) bits.push(m.energy);
    if (m.imported) bits.push("进口");
    return bits.length ? '<span class="grp">' + esc(bits.join(" · ")) + "</span>" : "";
  }
  function rowHtml(m) {
    var c = cellsOf(m), on = isSel(m), html = '<tr class="';
    /* 手机上一款一段：每格靠 data-label 写出自己的类别名；六类都没有的车型只写一句说明，不铺短横线 */
    var empty = TYPE_ORDER.every(function (t) { return c.cells[t] === "—"; });
    html += (on ? "sel " : "") + (empty ? "is-empty " : "") + (m.pending ? "is-pending" : "") + '" data-id="' + m.id + '">';
    html += '<td class="c-sel"><input type="checkbox" class="sel-model" aria-label="选择 ' + esc(displayName(m)) + '"' + (on ? " checked" : "") + "></td>";
    html += '<td class="c-name"><a class="mname" href="#/model/' + m.id + '">' + esc(displayName(m)) + "</a>" + subLine(m) + "</td>";
    html += '<td class="c-price' + (m.price ? "" : " is-na") + '" data-label="指导价">' + esc(m.price || "—") + "</td>";
    TYPE_ORDER.forEach(function (t) {
      var v = c.cells[t], label = ' data-label="' + esc(D.types[t]) + '"';
      if (v === "—") html += "<td class=\"none\"" + label + ">" + (m.pending && !isClient() ? "待采集" : "—") + "</td>";
      else if (v === "待确认") html += "<td class=\"todo\"" + label + '><span class="cv">待确认</span></td>';
      else html += "<td" + label + '><span class="cv">' + esc(v) + (c.todo.indexOf(t) >= 0 ? '<span class="tk">待确认</span>' : "") + "</span></td>";
    });
    return html + '<td class="c-grade">' + gradeHtml(gradeOf(m)) + "</td></tr>";
  }
  function tableHtml(ms) {
    var html = '<div class="tbl-wrap">';
    if (state.q || state.only) {
      html += '<div class="cap"><span>' + capText(ms) + "</span><span>";
      if (state.q) html += '<button type="button" class="linkbtn" data-clear-q>清除搜索</button>';
      if (state.route.brand !== "all" || state.route.camp !== "all") html += '<a href="#/models">看全部品牌</a>';
      html += "</span></div>";
    }
    /* 没查到的品牌，在总表里只占一段：一行品牌、一行列出在售车系；点品牌进去才是一款一行、六类政策的骨架。
     * 它们排在后面，也不铺开 700 多行“待采集”。只有经销商挂牌的品牌（没有官网原文）也这样收着，段首写明有几款挂牌。 */
    var fold = state.route.brand === "all" && state.tab === "all" && !state.q;
    /* 这一页要是全是还没查的品牌（一个都没查到），表头和勾选列都不用出 */
    var flat = fold && ms.every(function (m) { return brand(m.brand).pending; });
    html += '<table class="tbl' + (flat ? " is-flat" : "") + '">' + COLS + (flat ? "" : "<thead><tr>" +
      '<th class="c-sel"><input type="checkbox" id="sel-all" aria-label="全选当前列出的车型"' + (ms.length && ms.every(isSel) ? " checked" : "") + "></th>" +
      '<th class="c-name">车型</th><th class="c-price">指导价</th>' +
      TYPE_ORDER.map(function (t) {
        var on = state.sortCol === t;
        return '<th class="c-cat' + (on ? " is-sort" : "") + '" data-cat="' + t + '"' + (on ? ' aria-sort="descending"' : "") + ' title="点一下：该类别有信息的品牌排到最前面，再点恢复">' + esc(D.types[t]) + (on ? " ▾" : "") + "</th>";
      }).join("") +
      '<th class="c-grade">级别</th></tr></thead>');
    var brands = state.sortCol ? catSortBrands(D.brands.filter(function (b) { return ms.some(function (m) { return m.brand === b.id; }); }), ms) : D.brands;
    brands.forEach(function (b) {
      var rows = ms.filter(function (m) { return m.brand === b.id; });
      if (!rows.length) return;
      if (state.sortCol) rows = catSortRows(rows);
      html += '<tbody class="brand">' + bandHtml(b, rows);
      if ((b.pending || b.tier === 1) && fold) html += foldRow(rows, flat, b);
      else rows.forEach(function (m) { html += rowHtml(m); });
      html += "</tbody>";
    });
    return html + "</table></div>";
  }
  function foldRow(rows, flat, b) {
    var groups = [], byName = {}, html = '<tr class="fold' + (b && !b.pending ? " is-partial" : "") + '">' + (flat ? "" : '<td class="c-sel"></td>') + '<td colspan="' + (flat ? NCols : NCols - 1) + '" class="fold-cell' + (flat ? " is-flat" : "") + '">';
    if (b && !b.pending) {                       /* 查过、只有经销商挂牌的品牌：段首写明几款有挂牌 */
      var n = rows.filter(function (m) { var g = gradeOf(m); return g === "B" || g === "AB"; }).length;
      html += '<span class="fold-sum">经销商挂牌 ' + n + " 款</span>";
    }
    rows.forEach(function (m) {
      var g = m.group || "";
      if (!byName[g]) { byName[g] = { name: g, ms: [] }; groups.push(byName[g]); }
      byName[g].ms.push(m);
    });
    var multi = groups.length > 1;
    groups.forEach(function (g) {
      html += '<span class="fold-g">' + (multi && g.name ? '<span class="fold-grp">' + esc(g.name) + "</span>" : "");
      g.ms.forEach(function (m) {
        html += '<a href="#/model/' + m.id + '"' + (m.price ? ' title="指导价 ' + esc(m.price) + '"' : "") + ">" + esc(displayName(m)) + "</a>";
      });
      html += "</span>";
    });
    return html + "</td></tr>";
  }
  function emptyHtml() {
    var html = '<div class="empty"><p>没有匹配的车型。</p>';
    if (state.q) html += '<button type="button" class="linkbtn" data-clear-q>清除搜索</button>';
    if (state.only && !state.q) html += '<button type="button" class="linkbtn" data-clear-only>显示全部车型</button>';
    return html + "</div>";
  }
  function notesHtml() {
    var n = D.notes;
    return '<details class="notes" data-internal-only><summary>数据说明 · 人工填写的备份</summary><div class="nb">' +
      "<h3>收录规矩</h3><ul>" + lines(n.rules) + "</ul>" +
      "<h3>怎么拿到的</h3><ul>" + lines(n.method) + "</ul>" +
      "<h3>接下来盯什么</h3><ul>" + lines(n.watch) + "</ul>" +
      "<h3>人工填写的备份</h3><ul>" + lines(n.manual) + "</ul></div>" +
      '<div class="n-tools"><button type="button" class="btn" data-backup="export">导出备份</button><button type="button" class="btn" data-backup="import">导入备份</button>' +
      '<input type="file" id="import-file" accept=".json,application/json" hidden></div></details>';
  }
  function syncBoxes() {
    $$("input[data-indet]").forEach(function (el) { el.indeterminate = true; });
    var all = $("#sel-all");
    if (!all) return;
    var ms = listModels(), on = ms.length && ms.every(isSel);
    all.checked = on;
    all.indeterminate = !on && ms.some(isSel);
  }
  function renderMain(keepScroll) {
    var el = $("#stage"), r = state.route, sc = $(".panel-scroll"), top = keepScroll && sc ? sc.scrollTop : 0;
    if (r.view === "cover") { el.innerHTML = coverHtml(loadFailed && !isClient()); return; }
    if (r.view === "cat") { el.innerHTML = '<div class="panel"><div class="panel-scroll">' + catHtml(r.id) + "</div></div>"; return; }
    if (r.view === "detail") { el.innerHTML = '<div class="panel"><div class="panel-scroll">' + viewModel(r.id) + "</div></div>"; return; }
    var ms = listModels(), body = ms.length ? tableHtml(ms) : emptyHtml();
    if (loadFailed && !isClient()) body += '<div class="load-fail">其余品牌的车系清单没有读到：直接双击打开网页时读不到本地文件，请用预览地址打开。</div>';
    el.innerHTML = '<div class="panel"><div id="panel-top"></div><div class="panel-scroll">' + body + notesHtml() + "</div>" +
      /* 面板底栏：桌面是级别图例；手机是“A / B”两个字母 + 生成分享表，拇指够得着，标题那一行就不再放按钮 */
      '<div class="panel-foot lg-long"><span><b>A</b> 官方（官网、App、通函）</span><span><b>B</b> 经销商 / 直营门店确认</span><span><span class="red">待确认</span> = 现行原文尚未拿到</span></div>' +
      '<div class="panel-foot lg-short"><span class="lg-items"><span><b>A</b> 官方</span><span><b>B</b> 经销商 / 门店</span></span>' +
      '<button type="button" class="btn btn-primary foot-share" data-open-sheet' + (state.selected.length ? "" : " disabled") + ">生成分享表" +
      (state.selected.length ? "（" + state.selected.length + "）" : "") + "</button></div></div>";
    sc = $(".panel-scroll");
    if (sc) sc.scrollTop = top;
    renderHead();
    syncBoxes();
  }

  /* ---------- 封面：总览 ----------
   * 打开站点先看到的一屏：指标条（品牌、车型、现行政策、官方来源、30 天内到期）→ 六类政策公开情况 → 级别构成、到期 → 各阵营。
   * 数字都按总表同一套算法现算（级别、格子跟总表一致）。点某一类进按它排好的总表，点品牌、阵营进各自的页。 */
  var GRADE_ORDER = ["A", "AB", "B", "media", "todo", "pending", "none"];
  /* 板块：整体分析用的四分法，按品牌归属划。新能源 = 全系或主销是新能源的品牌（含传统集团下面的新能源子品牌）；合资、豪华按阵营；其余是自主 */
  var NEV_BRANDS = "leapmotor xiaomi xpeng li nio tesla ledao firefly aito shangjie luxeed stelato byd fcb denza galaxy zeekr smart ora wey fulwin icar avatr qiyuan deepal imm huajing aion voyah ep arcfox".split(" ");
  var SEG_ORDER = [["nev", "新能源"], ["jv", "合资"], ["premium", "豪华"], ["own", "自主"]];
  var SEG_NAME = { nev: "新能源", jv: "合资", premium: "豪华", own: "自主" };
  function segOf(b) { return b.camp === "jv" ? "jv" : b.camp === "premium" ? "premium" : NEV_BRANDS.indexOf(b.id) >= 0 ? "nev" : "own"; }
  /* 权益形态：这一条给的是什么。第三项是图例里的一句说明 */
  var FORMS = [["cash", "现金折扣", "尾款减免、限时价", "现金"], ["tradein", "置换补贴", "旧车换购", "置换"], ["finance", "金融让利", "0 息、低息、贴息", "金融"],
    ["equip", "配置赠送", "选装、车色、精品", "配置"], ["service", "用车服务", "质保、流量、充电、保养", "服务"], ["points", "积分", "", "积分"], ["other", "其他", "", "其他"]];
  var FORM_SEG = { cash: "fs-cash", tradein: "fs-tin", finance: "fs-fin", equip: "fs-eqp", service: "fs-svc", points: "fs-pts", other: "fs-oth" };
  var RE_FIN = /0\s*息|免息|低息|贴息|利率|年化|费率|首付|月供|月付|贷款|金融|融资租赁|利息|先享融|轻松贷|分期|期数/;
  var RE_PRICE = /专享价|一口价|权益价|入手价|售价|上市价|指导价|标价|抢定价|尊享价|先享价|限时价|定价/;
  var RE_SVC_TITLE = /ADS|NOA|辅助驾驶|领航|质保|保修|保养|流量|充电|补能|无忧|延保|救援|车联网|车机/;
  var RE_CASH_TITLE = /挂牌|现金|保险补贴|保险现金|保险支持|尾款|立减|直减|直降|降价|红包|购置税|购车补贴|油转电|购车基金/;
  var RE_EQP_TITLE = /选装|选配|套件|装备|外观|外饰|内饰|车色|车漆|车身|双色|轮毂|轮圈|座椅|套装|精品|礼包|附件|格栅|尾翼|踏板|车模|屏|音响|焕装|焕彩|膜类/;
  var RE_TIN = /置换|换购|以旧换新|报废|置换金|增换购|焕新/;
  var RE_SVC = /质保|保修|保养|首保|流量|充电|补能|电卡|救援|OTA|无忧|保险|NOA|ADS|辅助|领航|车机|取送车|代步|延保|车损|闪充|换电|网联|智联|座舱|泊车|导航|语音|售后|出行|等待礼|提车权|电池|免费使用|贵宾|管家|自燃|包赔|赔付/;
  var RE_EQP = /选装|选配|配置|升级|赠送|获赠|套装|座椅|轮毂|轮圈|车色|外观|内饰|冰箱|脚垫|精品|装备|礼包|加装|音响|悬架|外饰|车漆|标配|头枕|贴膜|太阳膜|改装|踏板|附件|车模|床垫|半价|防晕车|电动门|支架|按键/;
  var RE_CASH = /现金|尾款|立减|减免|红包|让利|挂牌|购车补贴|购车权益|购置税|订金|定金|膨胀|补贴|降价|直降|直减|折让|基金|车款|油卡|购物卡|京东卡|优惠/;
  /* 各形态的关键词表：积分、金融、服务、置换、配置、现金 */
  var FORM_WORDS = [["points", /积分/], ["finance", RE_FIN], ["service", RE_SVC], ["tradein", RE_TIN], ["equip", RE_EQP], ["cash", RE_CASH]];
  /* 一条权益的形态。金融、置换两个场景本身就是形态；新购、再购、推荐三个场景要看标题和内容：
     标题点明了的以标题为准（限时价是降价，选装件是配置，质保礼是服务）；标题看不出的，内容里先提到哪种就是哪种
    （一条权益常把几样东西写在一起：先写的是主体）。只写了一个数的再购补贴算现金 */
  function perkForm(p) {
    var title = String(p.title || ""), s = title + " " + String(p.value || ""), best = -1, hit = "other", i, at;
    if (p.type === "finance") return "finance";
    if (p.type === "tradein") return "tradein";
    if (RE_SVC_TITLE.test(title)) return "service";
    if (RE_PRICE.test(title) || RE_CASH_TITLE.test(title) || /价$/.test(title)) return "cash";   /* 标题以 价 结尾的（上市限时焕新价）是降价 */
    if (RE_EQP_TITLE.test(title)) return "equip";
    if (/基金/.test(s)) return "cash";                         /* 购车基金、出行基金、旅游基金都是抵钱用的 */
    for (i = 0; i < FORM_WORDS.length; i++) {            /* search 返回关键词第一次出现的位置，没有是 -1 */
      at = s.search(FORM_WORDS[i][1]);
      if (at >= 0 && best < 0) { best = at; hit = FORM_WORDS[i][0]; }
    }
    if (best >= 0) return hit;
    if (p.type === "repurchase" && /\d/.test(s)) return "cash";
    return "other";
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function pct(n, d) { return d ? Math.round(n * 100 / d) : 0; }
  function dayNum(d) { return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }   /* 日期只算到天 */
  /* 有效期里写的结束日。认得这几种写法：至 2026-12-31 ｜ 2026-12-01 至 12-31 ｜ 2026-12-01 至 2027-01-04 ｜ 2026 年 12 月 ｜ 12 月 31 日前；
     没写日期的（现行、随订单赠送、至大定开启日）返回 null。日 = 0 是上个月的最后一天，2026 年 12 月 就是到 12-31 */
  function endDate(when) {
    var w = String(when || ""), m, y, as = (D.asOf || "").split("-");
    function at(i) { return { y: +m[i], m: +m[i + 1], d: +m[i + 2] }; }
    m = w.match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*至\s*(\d{1,2})-(\d{1,2})(?!\d)/);
    if (m) { y = +m[1]; if (+m[4] < +m[2]) y++; return { y: y, m: +m[4], d: +m[5] }; }
    m = w.match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*至\s*(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return at(4);
    m = w.match(/至\s*(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return at(1);
    m = w.match(/(\d{4})\s*年\s*(\d{1,2})\s*月(?!\s*\d)/);
    if (m) return { y: +m[1], m: +m[2] + 1, d: 0 };
    m = w.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (m && /前|截止|截至|至/.test(w)) { y = +as[0]; if (+m[1] < +as[1]) y++; return { y: y, m: +m[1], d: +m[2] }; }
    return null;
  }
  /* 一条政策算哪一级（车型的级别是 gradeOf，这里只看这一条自己的出处） */
  function polGrade(p) {
    var a = false, b = false, media = false;
    if (p.manual) return p.grade === "A" ? "A" : p.grade === "B" ? "B" : "media";
    [p.quoteSrc, p.src].forEach(function (id) {
      var s = id && D.sources[id];
      if (!s) return;
      if (s.grade === "A") a = true; else if (s.grade === "B") b = true; else media = true;
    });
    return a && b ? "AB" : a ? "A" : b ? "B" : media ? "media" : "";
  }
  /* 同一条政策会挂在同一品牌的好几款车上（品牌通用的、政策包里的）：数条数时按 出处 + 类别 + 标题 + 内容 + 有效期 只算一次 */
  function polKey(p) { return p.manual ? "m|" + p.id : [p.quoteSrc || p.src, p.type, p.title, p.value, p.when].join("|"); }
  function coverStats() {
    var t0 = dayNum(new Date()), seen = {}, exp = {}, dlSeen = {}, s = {
      officialBrands: 0, grades: {}, offN: 0, offModels: 0, dlN: 0, dlModels: 0, dlCash: 0, fN: {}, forms: {}, formModels: {},
      brandOff: {}, brandForms: {}, brandTotal: {}, cat: {}, exp: [], segs: []
    };
    TYPE_ORDER.forEach(function (t) { s.cat[t] = { strong: 0, weak: 0, brands: {} }; });
    FORMS.forEach(function (f) { s.forms[f[0]] = { titles: {} }; });
    var bySeg = {};
    SEG_ORDER.forEach(function (x) {
      bySeg[x[0]] = { k: x[0], brands: 0, models: 0, offModels: 0, n: 0, dl: 0, forms: {}, brandOff: {}, titles: {}, pts: {}, dlM: {} };
      FORMS.forEach(function (f) { bySeg[x[0]].forms[f[0]] = 0; });
    });
    D.brands.forEach(function (b) {
      if (b.tier === 0) s.officialBrands++;
      bySeg[segOf(b)].brands++;
    });
    D.models.forEach(function (m) {
      var g = gradeOf(m), sg = bySeg[segOf(brand(m.brand))], hitF = {}, hitT = {}, fm = {}, isA = g === "A" || g === "AB";
      s.grades[g] = (s.grades[g] || 0) + 1;
      sg.models++;
      s.brandTotal[m.brand] = (s.brandTotal[m.brand] || 0) + 1;
      if (isA) { sg.offModels++; s.offModels++; sg.brandOff[m.brand] = (sg.brandOff[m.brand] || 0) + 1; s.brandOff[m.brand] = (s.brandOff[m.brand] || 0) + 1; }
      TYPE_ORDER.forEach(function (t) {
        var v = catHas(m, t);
        if (v === 2) { s.cat[t].strong++; s.cat[t].brands[m.brand] = 1; }
        else if (v === 1) s.cat[t].weak++;
      });
      policiesOf(m).forEach(function (p) {
        var k = polKey(p), f, pg, e, d, x, tk, bf;
        if (p.status !== "active") return;
        f = perkForm(p);
        pg = polGrade(p);
        /* 这款车带这个形态（按款数算，品牌通用的也挂在这款车上，照算）；有门店挂牌的车另记一笔 */
        if (pg === "A" || pg === "AB") fm[f] = 1;
        else if (pg === "B") { dlSeen[m.id] = 1; sg.dlM[m.id] = 1; }
        /* 各品牌自己的形态构成，主流形态用（品牌通用的不进来，不然一条就盖满全品牌） */
        if ((pg === "A" || pg === "AB") && !p.brandLevel) { bf = s.brandForms[m.brand] = s.brandForms[m.brand] || {}; bf[f] = (bf[f] || 0) + 1; }
        /* 常见权益按“有几款车型带这条”数：品牌通用的那条会挂在它家每一款车上，数进来就只剩它了，所以不算 */
        if ((pg === "A" || pg === "AB") && !p.brandLevel) {
          tk = f + "|" + p.title;
          if (!hitF[tk]) { hitF[tk] = 1; s.forms[f].titles[p.title] = (s.forms[f].titles[p.title] || 0) + 1; }
          if (!hitT[p.title]) { hitT[p.title] = 1; sg.titles[p.title] = (sg.titles[p.title] || 0) + 1; }
        }
        e = endDate(p.when);
        d = e ? dayNum(new Date(e.y, e.m - 1, e.d)) : NaN;
        var inWin = d >= t0 && d <= t0 + 30;                       /* 只算今天起 30 天内结束的 */
        if (inWin) {                                               /* 到期看的是多少款车、多少品牌受影响：挂到哪款车都记一款 */
          x = exp[d] = exp[d] || { d: new Date(e.y, e.m - 1, e.d), models: {}, brands: {} };
          x.models[m.id] = 1;
        }
        if (seen[k]) return;                                       /* 同一条政策挂在好几款车上的，条数只算一次 */
        seen[k] = 1;
        if (pg === "A" || pg === "AB") {
          s.offN++; s.fN[f] = (s.fN[f] || 0) + 1;
          sg.n++; sg.forms[f]++;
          if (f === "points") sg.pts[m.brand] = 1;
        } else { s.dlN++; sg.dl++; if (f === "cash") s.dlCash++; }
        if (inWin) x.brands[m.brand] = (x.brands[m.brand] || 0) + 1;
      });
      Object.keys(fm).forEach(function (f2) { s.formModels[f2] = (s.formModels[f2] || 0) + 1; });
    });
    s.dlModels = Object.keys(dlSeen).length;
    s.exp = Object.keys(exp).map(function (k) { return exp[k]; }).sort(function (a, c) { return a.d - c.d; });
    s.segs = SEG_ORDER.map(function (x) { return bySeg[x[0]]; });
    return s;
  }
  /* 分段横条：list = [[占全部的百分比, 颜色类], …]，没占到的部分是底色 */
  function segBar(list, thick) {
    return '<div class="sbar' + (thick ? " is-thick" : "") + '">' + list.filter(function (x) { return x[0] > 0; }).map(function (x) {
      return '<i class="' + x[1] + '" style="width:' + x[0] + '%"></i>';
    }).join("") + "</div>";
  }
  /* 一串并列的小项（品牌、权益名）：每一项自成一块，换行时不会被拆开 */
  function brandLinks(bs, max, more) {
    return bs.slice(0, max).map(function (b) { return '<span class="it"><a href="#/brand/' + b.id + '">' + esc(b.name) + "</a></span>"; }).join("") +
      (more && bs.length > max ? '<span class="it">等 ' + bs.length + " 个品牌</span>" : "");
  }
  function kpi(label, value, unit, bar, sub) {
    return '<div class="kpi"><p class="kpi-l">' + label + '</p><p class="kpi-v">' + fmtNum(value) + (unit ? "<small>" + unit + "</small>" : "") + "</p>" +
      (bar ? '<div class="kpi-bar">' + bar + "</div>" : "") + '<p class="kpi-s">' + sub + "</p></div>";
  }
  function coverHtml(loadFail) {
    var s = coverStats(), n = D.models.length, nb = D.brands.length, thisYear = new Date().getFullYear(), verified = 0, html;
    var cnt = function (o, k) { return o[k] || 0; };
    /* 形态横条：o 是各形态的条数 */
    var formBar = function (o, total, thick) { return segBar(FORMS.map(function (f) { return [pct(cnt(o, f[0]), total), FORM_SEG[f[0]]]; }), thick); };
    /* 占比最高的前几种形态，写成 用车服务 34% · 金融让利 22% */
    var topForms = function (o, total, k) {
      return FORMS.filter(function (f) { return cnt(o, f[0]); }).sort(function (a, c) { return cnt(o, c[0]) - cnt(o, a[0]); }).slice(0, k)
        .map(function (f) { return f[1] + " " + pct(cnt(o, f[0]), total) + "%"; }).join(" · ");
    };
    /* {品牌编号: 车型数} 取前几名，写成带链接的 比亚迪 37 款 */
    var brandTop = function (o, k) {
      return Object.keys(o).sort(function (a, c) { return o[c] - o[a]; }).slice(0, k)
        .map(function (id) { return '<span class="it"><a href="#/brand/' + id + '">' + esc(brand(id).name) + "</a> " + o[id] + " 款</span>"; }).join("");
    };
    var line = function (k, v) { return v ? '<p class="s-l"><b>' + k + '</b><span class="its">' + v + "</span></p>" : ""; };
    var fmtD = function (d) { return (d.getFullYear() !== thisYear ? d.getFullYear() + "-" : "") + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); };
    GRADE_ORDER.forEach(function (g) { if (/^(A|AB|B|media)$/.test(g)) verified += s.grades[g] || 0; });
    html = '<div class="cover"><div class="cover-in">';
    html += '<div class="cv-head"><div><h2>总览</h2><p class="desc">' + nb + " 个品牌 · " + n + " 款在售车型 · 数据截至 " + esc(D.asOf) + '</p></div><a class="btn btn-primary" href="#/models">查看全部车型</a></div>';
    /* 指标条：三张卡，回答在谁那儿能查到、门店在给什么、什么时间截止 */
    var e0 = s.exp[0], ebc = {};
    s.exp.forEach(function (x) { Object.keys(x.brands).forEach(function (b) { ebc[b] = 1; }); });
    var eTop = e0 ? Object.keys(e0.brands).sort(function (a, c) { return e0.brands[c] - e0.brands[a]; }).slice(0, 3)
      .map(function (id) { return brand(id).name; }) : [];
    html += '<div class="cv-kpi">' +
      (s.officialBrands === nb
        ? kpi("品牌", nb, "个", segBar([[100, "sg-a"]]), "全部有官网现行政策 · 已核实 " + fmtNum(verified) + " 款")
        : kpi("官方公示", s.officialBrands, " / " + nb + " 个品牌", segBar([[pct(s.officialBrands, nb), "sg-a"]]), "已核实 " + fmtNum(verified) + " 款车型的现行政策")) +
      kpi("门店挂牌", s.dlModels, "款", segBar([[pct(s.dlModels, n), "sg-a"]]), "现金让利为主") +
      kpi("30 天内到期", Object.keys(ebc).length, "个品牌", "",
        e0 ? "最集中 " + fmtD(e0.d) + "：" + eTop.join("、") + " 等" : "近 30 天没有写明结束日的政策") +
      "</div>";
    /* 谁在给：官方公示最全的品牌，按公示权益的车型数排 */
    var offBrands = D.brands.filter(function (b) { return s.brandOff[b.id]; })
      .sort(function (a, c) { return s.brandOff[c.id] - s.brandOff[a.id] || (a.name < c.name ? -1 : 1); });
    var noOff = D.brands.filter(function (b) { return !s.brandOff[b.id]; });
    var rest = offBrands.slice(8), restMin = 0, restMax = 0;
    rest.forEach(function (b) { var c2 = s.brandOff[b.id]; if (!restMin || c2 < restMin) restMin = c2; if (c2 > restMax) restMax = c2; });
    html += '<div class="cv-row"><section class="cv-card"><div class="cv-h"><h3>谁在给 · 官方公示最全的品牌</h3><span class="cv-meta">' + offBrands.length + " 个品牌官网有现行政策 · 按公示的车型数排</span></div>" +
      '<table class="cv-t cv-brand"><thead><tr><th>品牌</th><th class="c-bar">公示覆盖</th><th class="num n1">车型</th><th class="f">主要形态</th></tr></thead><tbody>';
    offBrands.slice(0, 8).forEach(function (b) {
      var off = s.brandOff[b.id], tot = s.brandTotal[b.id] || off, bf = s.brandForms[b.id] || {}, bn = Object.keys(bf).reduce(function (acc, f2) { return acc + bf[f2]; }, 0);
      html += '<tr><td class="nm"><a href="#/brand/' + b.id + '">' + esc(b.name) + "</a></td>" +
        '<td class="c-bar">' + segBar([[pct(off, tot), "sg-a"]]) + "</td>" +
        '<td class="num n1"><b>' + off + "</b><small>" + pct(off, tot) + "%</small></td>" +
        '<td class="f"><span class="its">' + (bn ? topForms(bf, bn, 2) : "—") + "</span></td></tr>";
    });
    html += "</tbody></table>";
    if (rest.length) html += '<p class="cv-foot">其余公示品牌 ' + rest.length + " 个，各 " + restMin + (restMax > restMin ? "–" + restMax : "") + " 款</p>";
    if (noOff.length) html += '<details class="cv-more"><summary>' + noOff.length + " 个品牌官网没有查到现行政策，只有门店挂牌</summary><div class=\"its\">" +
      noOff.map(function (b) { return '<span class="it"><a href="#/brand/' + b.id + '">' + esc(b.name) + "</a></span>"; }).join("") + "</div></details>";
    html += "</section>";
    /* 给了什么：官方权益按性质分形态，看多少款车型拿到 */
    html += '<section class="cv-card"><div class="cv-h"><h3>给了什么 · 权益形态</h3><span class="cv-meta">占有官方公示的 ' + fmtNum(s.offModels) + " 款车</span></div>" +
      '<table class="cv-t cv-cat"><thead><tr><th>形态</th><th class="c-bar">占有官方公示的车型</th><th class="num n1">车型</th></tr></thead><tbody>';
    FORMS.forEach(function (f) {
      var c = cnt(s.formModels, f[0]);
      if (!c) return;
      html += '<tr><td class="nm">' + f[1] + (f[2] ? '<span class="d">' + f[2] + "</span>" : "") + "</td>" +
        '<td class="c-bar">' + segBar([[pct(c, s.offModels), "sg-a"]]) + "</td>" +
        '<td class="num n1"><b>' + c + "</b><small>" + pct(c, s.offModels) + "%</small></td></tr>";
    });
    html += "</tbody></table></section></div>";
    /* 六类权益公开情况 + 30 天内到期 */
    html += '<div class="cv-row"><section class="cv-card"><div class="cv-h"><h3>六类权益公开情况</h3><span class="cv-meta">占全部在售车型 · <i class="sw sg-a"></i>已核实<i class="sw sg-todo"></i>待确认</span></div>' +
      '<table class="cv-t cv-cat"><thead><tr><th>类别</th><th class="c-bar">占全部车型</th><th class="num n1">车型</th><th class="num n2">品牌</th></tr></thead><tbody>';
    TYPE_ORDER.forEach(function (t) {
      var c = s.cat[t];
      html += '<tr data-cover-cat="' + t + '" title="看' + esc(D.types[t]) + '整体都有哪些"><td class="nm"><a href="#/cat/' + t + '" data-cover-cat="' + t + '">' + esc(D.types[t]) + "</a></td>" +
        '<td class="c-bar">' + segBar([[pct(c.strong, n), "sg-a"], [pct(c.weak, n), "sg-todo"]]) + "</td>" +
        '<td class="num n1"><b>' + c.strong + "</b><small>" + pct(c.strong, n) + "%</small></td>" +
        '<td class="num n2">' + Object.keys(c.brands).length + "</td></tr>";
    });
    html += "</tbody></table></section>";
    html += '<section class="cv-card"><div class="cv-h"><h3>30 天内到期</h3><span class="cv-meta">按结束日 · 涉及多少款车</span></div>';
    if (!s.exp.length) html += '<p class="cv-none">30 天内没有写明结束日的政策。</p>';
    else {
      html += '<ul class="cv-exp">';
      s.exp.forEach(function (x) {
        var bl = D.brands.filter(function (b) { return x.brands[b.id]; })
          .sort(function (a, c) { return x.brands[c.id] - x.brands[a.id]; });
        html += '<li><span class="d">' + fmtD(x.d) + "</span>" +
          '<span class="b its">' + brandLinks(bl, 4, true) + "</span>" +
          '<span class="v"><b>' + Object.keys(x.models).length + "</b> 款车</span></li>";
      });
      html += "</ul>";
    }
    html += "</section></div>";
    /* 分板块情况：新能源、合资、豪华、自主各一块，看公开程度、形态构成、集中在哪几家 */
    html += '<section class="cv-card"><div class="cv-h"><h3>分板块情况</h3><span class="cv-meta">官方公布的权益 · 按品牌归属划分</span></div><div class="cv-segs">';
    s.segs.forEach(function (sg) {
      var nm = SEG_NAME[sg.k], pts = Object.keys(sg.pts).map(function (id) { return '<span class="it"><a href="#/brand/' + id + '">' + esc(brand(id).name) + "</a></span>"; }).join("");
      var dlM = Object.keys(sg.dlM).length;
      html += '<article class="cv-seg"><div class="s-h"><h4>' + nm + '</h4><span class="s-m">' + sg.brands + " 个品牌 · " + sg.models + ' 款车型</span></div>' + formBar(sg.forms, sg.n, true) +
        '<dl class="s-k"><div><dt>官方覆盖</dt><dd>' + sg.offModels + '<small>款 · ' + pct(sg.offModels, sg.models) + '%</small></dd></div><div><dt>门店挂牌</dt><dd>' + (dlM ? dlM + "<small>款</small>" : "—") + "</dd></div></dl>" +
        line("主要形态", topForms(sg.forms, sg.n, 2)) +
        line("权益最多", brandTop(sg.brandOff, 3)) +
        line("用积分的", pts) +
        "</article>";
    });
    html += "</div></section>";
    if (loadFail) html += '<div class="load-fail">其余品牌的车系清单没有读到：直接双击打开网页时读不到本地文件，请用预览地址打开。</div>';
    return html + "</div></div>";
  }

  /* ---------- 勾选 ---------- */
  function saveUI() { store(UI_KEY, JSON.stringify({ sel: state.selected })); }
  function loadUI() {
    var valid = {};
    D.models.forEach(function (m) { valid[m.id] = 1; });
    try {
      var o = JSON.parse(store(UI_KEY) || "{}");
      state.selected = Array.isArray(o.sel) ? uniq(o.sel.filter(function (id) { return valid[id]; })) : [];
    } catch (e) { state.selected = []; }
  }
  function applySelection(ids) {
    state.selected = ids;
    saveUI();
    if (state.tab === "sel" && !ids.length) state.tab = "all";
    $$("tr[data-id]").forEach(function (tr) {
      var on = state.selected.indexOf(tr.getAttribute("data-id")) >= 0;
      tr.classList.toggle("sel", on);
      var cb = tr.querySelector(".sel-model");
      if (cb) cb.checked = on;
    });
    syncBoxes(); renderTree(); renderHead(); syncShareBtns();
  }
  function toggleSel(id, on) {
    var ids = state.selected.slice(), i = ids.indexOf(id), wasSel = state.tab === "sel";
    if (on && i < 0) ids.push(id);
    if (!on && i >= 0) ids.splice(i, 1);
    applySelection(ids);
    if (wasSel && !on) { if (state.tab === "sel") renderMain(true); else renderMain(); }
  }
  function selectListed(ms, on) {
    var ids = state.selected.slice();
    ms.forEach(function (m) { var i = ids.indexOf(m.id); if (on && i < 0) ids.push(m.id); if (!on && i >= 0) ids.splice(i, 1); });
    applySelection(ids);
  }

  /* ---------- 车型详情 ---------- */
  function metaItems(m, g, n) {
    var items = [], b = brand(m.brand);
    if (m.price) items.push("指导价 " + esc(m.price));
    if (m.ah && m.level) items.push(esc(m.level) + (m.energy ? " · " + esc(m.energy) : ""));
    if (m.launch) items.push(esc(m.launch) + " 上市");
    if (m.group && b.groups && b.groups.length > 1) items.push(esc(m.group));
    items.push("级别 " + gradeHtml(g));
    items.push("更新 " + esc(m.updated));
    items.push(n.active + " 项现行");
    if (n.todo) items.push('<span class="g-todo">' + n.todo + " 项待确认</span>");
    if (n.ended) items.push(n.ended + " 项已结束");
    return items;
  }
  /* 好友推荐一类分两行写：推荐人得什么、被推荐人得什么（数据里带 who 的才这样写） */
  var WHO = { referrer: "推荐人", referee: "被推荐人" };
  function whoHtml(w) {
    return Object.keys(WHO).map(function (k) {
      return w[k] ? '<p class="who"><span class="w-k">' + WHO[k] + '</span><span class="w-v">' + esc(w[k]) + "</span></p>" : "";
    }).join("");
  }
  /* 详情页的一条政策：标题、内容、有效期，需要条件的带一句说明。不摆原文，不摆逐条的出处（页尾有汇总）。 */
  function policyItem(p, m, hideWhen) {
    var marks = [], title = srcTitle(p);
    if (p.brandLevel) marks.push("品牌通用");
    if (p.variant) {                             /* 同一款车有多个版本各有一套权益时，标出这条是哪个版本的 */
      var vs = uniq(policiesOf(m).map(function (q) { return q.variant; }).filter(Boolean));
      if (vs.length > 1) marks.push(esc(p.variant));
    }
    if (p.manual && !isClient()) marks.push("人工填写");
    if (p.status === "todo") marks.push('<span class="todo">待确认</span>');
    else if (p.status === "ended") marks.push("已结束");
    if (p.when && p.when !== "现行" && !hideWhen) marks.push(esc(p.when));
    var hasWho = p.who && p.status !== "todo";
    /* 官网订购页的条目名称是从内容里切出来的，切出来和内容一样（「21 英寸轮圈限时 6 折」）就只留一句，别上下两行重复 */
    var one = null;
    if (!hasWho && p.value && p.value !== "待确认" && p.title) {
      if (p.value === p.title) one = p.title;
      else if (p.value.indexOf(p.title) === 0) one = p.value;
      else if (p.title.indexOf(p.value) === 0) one = p.title;
    }
    var html = '<div class="pol"' + (title ? ' title="' + title + '"' : "") + ">";
    if (one) {
      html += '<p class="v">' + esc(one);
      if (marks.length) html += '<span class="mk">' + marks.join('<span aria-hidden="true"> · </span>') + "</span>";
      html += "</p>";
    } else {
      html += '<p class="l1"><span class="t">' + esc(p.title) + "</span>";
      if (marks.length) html += '<span class="mk">' + marks.join('<span aria-hidden="true"> · </span>') + "</span>";
      html += "</p>";
      /* 带 who 的（好友推荐）只出“推荐人 / 被推荐人”两行，不再重复一遍连着写的那句 */
      if (p.value !== "待确认" && !hasWho) html += '<p class="v">' + esc(p.value) + "</p>";
    }
    if (hasWho) html += whoHtml(p.who);
    html += para(p.brief, "brief");
    if (p.manual) html += '<p class="mtools" data-internal-only><button type="button" class="linkbtn" data-edit="' + esc(p.id) + '">编辑</button> <button type="button" class="linkbtn" data-del="' + esc(p.id) + '">删除</button></p>';
    return html + "</div>";
  }
  function viewModel(id) {
    var m = model(id), b = brand(m.brand), pols = policiesOf(m), g = gradeOf(m), n = { active: 0, todo: 0, ended: 0 };
    pols.forEach(function (p) { if (n[p.status] !== undefined) n[p.status]++; });
    var off = officialOf(m);
    var html = '<div class="det"><p class="crumb"><span><a href="#/models">全部车型</a><span class="sep" aria-hidden="true">›</span><a href="#/brand/' + b.id + '">' + esc(b.name) + "</a></span>" +
      '<button type="button" class="linkbtn" data-back>返回总表</button></p>';
    html += "<h2>" + esc(displayName(m)) + (m.imported ? '<span class="imp">进口</span>' : "") + "</h2>";
    html += '<p class="meta">' + metaItems(m, g, n).map(function (s) { return "<span>" + s + "</span>"; }).join("") + "</p>";
    if (off) html += '<p class="off">' + ICON.ext + '<a href="' + esc(off.url) + '" target="_blank" rel="noopener noreferrer">' + esc(off.label) + "</a>" +
      (off.blocked ? ' <span data-internal-only>（自动访问被拒）</span>' : "") + "</p>";
    html += para(m.summary, "sum") + para(m.note, "mnote");
    /* 六类各一张方块卡：有内容的排前面，空的排最后；每张卡默认铺到约 160 字（至多 4 条，条目长的少铺），
       多的收进“展开其余 N 项”，已结束的收进折叠——点开一屏能看全，要细节再展开 */
    var cards = [];
    TYPE_ORDER.forEach(function (t) {
      var ls = pols.filter(function (p) { return p.type === t; }), key = "model|" + id + "|" + t;
      var live = ls.filter(function (p) { return p.status !== "ended"; }), done = ls.filter(function (p) { return p.status === "ended"; });
      var own = live.filter(function (p) { return !p.manual; });
      var sameWhen = own.length && own.every(function (p) { return p.when && p.when === own[0].when; }) && own[0].when !== "现行" ? own[0].when : "";
      var cap = 0, budget = 0;
      if (state.formOpen === key) cap = live.length;
      else {
        for (var i = 0; i < live.length && i < 4; i++) {
          var L = (live[i].value || "").length + (live[i].brief || "").length + 14;
          if (i > 0 && budget + L > 160) break;
          budget += L; cap = i + 1;
        }
        if (!cap && live.length) cap = 1;
      }
      var extra = live.length - cap;
      var body = "";
      if (!ls.length && state.formOpen !== key) body = '<p class="empty-line">' + (m.pending && !isClient() ? "待采集" : "—") + "</p>";
      else {
        live.slice(0, cap).forEach(function (p) { body += policyItem(p, m, !!sameWhen && !p.manual); });
        if (extra > 0) body += '<div class="d-extra" hidden>' +
          live.slice(cap).map(function (p) { return policyItem(p, m, !!sameWhen && !p.manual); }).join("") + "</div>" +
          '<p class="d-more"><button type="button" class="linkbtn" data-more>展开其余 ' + extra + " 项</button></p>";
        if (done.length) body += '<details class="d-done"><summary>已结束 ' + done.length + " 项</summary>" +
          done.map(function (p) { return policyItem(p, m, !!sameWhen && !p.manual); }).join("") + "</details>";
      }
      body += manualZone(key);
      cards.push({ t: t, has: ls.length > 0 || state.formOpen === key, html:
        '<section class="d-card' + (ls.length || state.formOpen === key ? "" : " is-empty") + '">' +
        '<div class="d-h"><h3>' + esc(D.types[t]) + (D.typeNotes && D.typeNotes[t] ? '<span class="tnote">' + esc(D.typeNotes[t]) + "</span>" : "") + "</h3>" +
        (sameWhen ? '<span class="d-when">' + esc(sameWhen) + "</span>" : "") + "</div>" +
        '<div class="d-b">' + body + "</div></section>" });
    });
    cards.sort(function (a, c) { return (a.has === c.has ? TYPE_ORDER.indexOf(a.t) - TYPE_ORDER.indexOf(c.t) : a.has ? -1 : 1); });
    /* 六类卡片后面只留一行汇总的出处 */
    return html + '<div class="d-grid">' + cards.map(function (c) { return c.html; }).join("") + "</div>" +
      sourceLine(pols.filter(function (p) { return p.status !== "ended"; }), m) + "</div>";
  }

  /* ---------- 类别汇总页：这一类权益整体都有哪些（封面六类点进来） ----------
   * 行情附表式：品牌一行分组行，下面逐条一行，列为 权益 / 有效期 / 款车 / 来源。
   * 品牌按“多少款车有官方（A 级）权益”排，官方条目排在门店条目前面；同一品牌里几款车共用的同一条只出现一次。 */
  /* 类别汇总页：一个品牌里同名、同等级的权益并成一行——官网各车型卡片的原话常有出入（"自提车之日起…""自交车之日起…"），
     按原话逐条列，同一个权益会占好几行。款数取并集；内容写覆盖车型最多的那一种，不止一种时后面标"等 N 种"；
     有效期不一致时写"最早至 X"。整页按品牌分组，品牌按官方覆盖的款数排 */
  function catHtml(t) {
    function text(p) { return p.value && p.value !== "待确认" ? String(p.value) : ""; }
    function whenOf(it) {
      var ws = Object.keys(it.whens).filter(function (w) { return w && w !== "现行"; }).sort(function (a, c) { return it.whens[c] - it.whens[a]; });
      if (ws.length < 2) return ws.length ? ws[0] : "—";
      var end = null;                                          /* 写了结束日的里面最早的一个 */
      ws.forEach(function (w) {
        var e = endDate(w);
        if (!e) return;
        var d = new Date(e.y, e.m - 1, e.d);
        if (!end || d < end) end = d;
      });
      return end ? "最早至 " + end.getFullYear() + "-" + pad2(end.getMonth() + 1) + "-" + pad2(end.getDate()) : ws[0];
    }
    var brands = {};
    D.models.forEach(function (m) {
      policiesOf(m).forEach(function (p) {
        if (p.type !== t || p.status !== "active") return;
        var b = brands[m.brand] = brands[m.brand] || { models: {}, offModels: {}, items: {} };
        b.models[m.id] = 1;
        var off = polGrade(p) === "A" || polGrade(p) === "AB";
        if (off) b.offModels[m.id] = 1;
        var k = polGrade(p) + "|" + p.title;
        var it = b.items[k] = b.items[k] || { title: p.title, grade: polGrade(p), models: {}, off: off, vals: Object.create(null), whens: Object.create(null) };
        it.models[m.id] = 1;
        if (off) it.off = true;
        if (text(p)) it.vals[text(p)] = (it.vals[text(p)] || 0) + 1;
        it.whens[p.when || ""] = (it.whens[p.when || ""] || 0) + 1;
      });
    });
    var rows = Object.keys(brands).map(function (bid) {
      var b = brands[bid];
      return { b: brand(bid), mc: Object.keys(b.models).length, offMc: Object.keys(b.offModels).length,
        items: Object.keys(b.items).map(function (k) {
          var it = b.items[k], vs = Object.keys(it.vals).sort(function (a, c) { return it.vals[c] - it.vals[a]; });
          return { title: it.title, grade: it.grade, v: vs[0] || "", n: vs.length, c: Object.keys(it.models).length, off: it.off, when: whenOf(it) };
        }) };
    }).filter(function (r) { return r.b; })
      .sort(function (a, c) { return c.offMc - a.offMc || c.mc - a.mc || (a.b.name < c.b.name ? -1 : 1); });
    var totM = {}, totI = 0;
    rows.forEach(function (r) {
      r.items.sort(function (x, y) { return (y.off ? 1 : 0) - (x.off ? 1 : 0) || y.c - x.c || (x.title < y.title ? -1 : 1); });
      totI += r.items.length;
      Object.keys(brands[r.b.id].models).forEach(function (k) { totM[k] = 1; });
    });
    var html = '<div class="det"><p class="crumb"><span><a href="#/">总览</a><span class="sep" aria-hidden="true">›</span><a href="#/models">全部车型</a><span class="sep" aria-hidden="true">›</span>' + esc(D.types[t]) + "</span></p>";
    html += "<h2>" + esc(D.types[t]) + (D.typeNotes && D.typeNotes[t] ? '<span class="imp">' + esc(D.typeNotes[t]) + "</span>" : "") + "</h2>";
    html += '<p class="meta"><span>' + rows.length + " 个品牌有这类权益</span><span>涉及 " + Object.keys(totM).length + " 款车</span><span>共 " + totI + " 项</span><span>数据截至 " + esc(D.asOf) + "</span></p>";
    html += '<div class="catv"><table class="cat-t"><colgroup><col><col style="width:190px"><col style="width:72px"><col style="width:80px"></colgroup><thead><tr><th>权益</th><th>有效期</th><th class="num">款车</th><th class="num">来源</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr class="cat-b"><th colspan="4" scope="rowgroup"><a href="#/brand/' + r.b.id + '">' + esc(r.b.name) + "</a><span>" + r.mc + " 款车 · " + r.items.length + " 项</span></th></tr>";
      r.items.forEach(function (it) {
        var tl = String(it.title || ""), body;
        if (it.v && (!tl || it.v === tl || it.v.indexOf(tl) === 0 || tl.indexOf(it.v) === 0)) body = '<span class="v">' + esc(it.v) + "</span>";   /* 内容已带着标题的，只写内容 */
        else body = '<span class="t">' + esc(tl) + "</span>" + (it.v ? '<span class="v">' + esc(it.v) + "</span>" : "");
        if (it.n > 1) body += '<span class="n">等 ' + it.n + " 种</span>";
        html += "<tr>" +
          '<td class="c-p">' + body + "</td>" +
          '<td class="c-w">' + esc(it.when) + "</td>" +
          '<td class="num c-c">' + it.c + "</td>" +
          '<td class="c-g"><span class="g">' + (GRADE_LABEL[it.grade] || "—") + "</span></td></tr>";
      });
    });
    if (!rows.length) html += '<tr><td colspan="4" class="c-p">现行的官方政策里没有查到这一类。</td></tr>';
    return html + "</tbody></table></div></div>";
  }

  /* ---------- 分享表 ---------- */
  function yearMonth() { var p = D.asOf.split("-"); return p[0] + " 年 " + parseInt(p[1], 10) + " 月"; }
  function defaultTitle() { return "竞品商务政策速览 · " + yearMonth(); }
  function sheetTitle() { return state.sheetTitle || defaultTitle(); }
  function sheetGroups() {
    var ms = selectedModels();
    return D.brands.map(function (b) { return { b: b, ms: ms.filter(function (m) { return m.brand === b.id; }) }; }).filter(function (g) { return g.ms.length; });
  }
  function sheetRow(m) {
    var c = cellsOf(m), html = "<tr>";
    html += '<td class="model">' + esc(displayName(m)) + (m.imported ? "（进口）" : "") + "</td>";
    html += '<td class="price">' + esc(m.price || "—") + "</td>";
    TYPE_ORDER.forEach(function (t) {
      var v = c.cells[t];
      if (v === "—") html += '<td class="none">' + (m.pending && !isClient() ? "待采集" : "—") + "</td>";
      else if (v === "待确认") html += '<td class="todo">待确认</td>';
      else html += "<td>" + esc(v) + (c.todo.indexOf(t) >= 0 ? '<span class="tk">待确认</span>' : "") + "</td>";
    });
    return html + '<td class="last">' + GRADE_LABEL[gradeOf(m)] + "</td></tr>";
  }
  /* 分享表有头、尾和两种排法。横版对比表是一款一行、六类政策并排（1500 宽）；竖版长图是一款一块、六类逐行（750 宽），
     手机默认竖版：导出的图在微信里不用放大就能看清。版式随时能切，数据和文字完全一样。 */
  function sheetHead(groups, ms) {
    var html = '<h2 class="sh-title">' + esc(sheetTitle()) + "</h2>";
    html += '<p class="sh-meta">数据截至 ' + esc(D.asOf) + "　共 " + ms.length + " 款车型" +
      (groups.length > 1 ? "　" + groups.map(function (g) { return g.b.name + " " + g.ms.length + " 款"; }).join(" · ") : "") + "</p>";
    return html;
  }
  function sheetWideBody(groups) {
    var html = '<table class="sh-t"><colgroup><col style="width:250px"><col style="width:136px"><col><col><col><col><col><col><col style="width:72px"></colgroup><thead><tr><th>车型</th><th>指导价</th>' +
      TYPE_ORDER.map(function (t) { return "<th>" + esc(D.types[t]) + "</th>"; }).join("") + "<th>级别</th></tr></thead>";
    groups.forEach(function (g) {
      html += '<tbody><tr class="grp"><th colspan="' + (NCols - 1) + '">' + esc(g.b.name) + "</th></tr>";   /* 分享表没有勾选列，比总表少一列 */
      g.ms.forEach(function (m) { html += sheetRow(m); });
      html += "</tbody>";
    });
    html += "</table>";
    return html;
  }
  function sheetTallBody(groups) {
    function row(k, v, todo) {
      var cls = v === "—" ? " none" : v === "待确认" ? " todo" : "";
      return '<div class="sh-r"><span class="sh-k">' + esc(k) + '</span><span class="sh-v' + cls + '">' + esc(v) +
        (todo && !cls ? '<span class="tk">待确认</span>' : "") + "</span></div>";
    }
    var html = '<div class="sh-list">';
    groups.forEach(function (g) {
      html += '<div class="sh-grp">' + esc(g.b.name) + "</div>";
      g.ms.forEach(function (m) {
        var c = cellsOf(m);
        html += '<section class="sh-m"><h3 class="sh-name">' + esc(displayName(m)) + (m.imported ? "（进口）" : "") + "</h3>" +
          '<p class="sh-sub">' + esc(m.price ? "指导价 " + m.price : "指导价 —") + "　级别 " + (isClient() && GRADE_LABEL[gradeOf(m)] === "待采集" ? "—" : GRADE_LABEL[gradeOf(m)]) + '</p><div class="sh-rows">';
        TYPE_ORDER.forEach(function (t) { html += row(D.types[t], m.pending && !isClient() && c.cells[t] === "—" ? "待采集" : c.cells[t], c.todo.indexOf(t) >= 0); });
        html += "</div></section>";
      });
    });
    return html + "</div>";
  }
  function sheetFoot(waiting) {
    var html = '<p class="sh-foot">注：“—”为官网未列；<span class="red">待确认</span>为现行原文尚未拿到（数字来自媒体报道或预售期信息）。' +
      (waiting ? "“待采集”为还没开始采集政策的品牌。" : "") +
      "级别 A = 官方（官网、App、通函），B = 经销商或直营门店确认。</p>" +
      '<p class="sh-foot">来源：各品牌官网、订车页活动规则、品牌新闻稿及经销商挂牌，读取日期 ' + esc(D.asOf) + "。</p>";
    return html;
  }
  function sheetHtml() {
    var groups = sheetGroups(), tall = state.fmt === "tall";
    var waiting = !isClient() && groups.some(function (g) { return g.ms.some(function (m) { return m.pending; }); });
    return '<div class="sheet' + (tall ? " is-tall" : "") + '">' + sheetHead(groups, selectedModels()) +
      (tall ? sheetTallBody(groups) : sheetWideBody(groups)) + sheetFoot(waiting) + "</div>";
  }
  function tableText(ms) {
    var rows = [];
    D.brands.forEach(function (b) {
      var rowsB = ms.filter(function (m) { return m.brand === b.id; });
      if (!rowsB.length) return;
      rows.push([b.name]);
      rowsB.forEach(function (m) {
        var c = cellsOf(m), r = [displayName(m), m.price || ""];
        TYPE_ORDER.forEach(function (t) {
          var v = c.cells[t];
          r.push(v === "—" ? (m.pending && !isClient() ? "待采集" : "") : v + (c.todo.indexOf(t) >= 0 && v.indexOf("待确认") < 0 ? "（待确认）" : ""));
        });
        r.push(GRADE_LABEL[gradeOf(m)]);
        rows.push(r);
      });
    });
    var cell = function (s) { return String(s).replace(/[\t\r\n]+/g, " "); };
    var head = ["车型", "指导价"].concat(TYPE_ORDER.map(function (t) { return D.types[t]; }), ["级别"]);
    return [head].concat(rows).map(function (r) { return r.map(cell).join("\t"); }).join("\n");
  }
  function fileTitle() { return sheetTitle().replace(/[\\\x2f:*?"<>|]/g, " ").trim(); }
  function fitSheet() {
    var holder = $("#sheet-holder"), sheet = holder.firstElementChild;
    if (!sheet) return;
    var w = sheet.offsetWidth, h = sheet.offsetHeight, pad = window.innerWidth > 960 ? 48 : 24;
    if (!w || !h) return;
    var scale = Math.min(1, (window.innerWidth - pad) / w);
    /* 横版对比表有 1400 宽，窄屏上不缩成一条缝：至少留 0.55 倍，画面里左右滑动看。竖版长图整张缩到屏幕宽，直接读 */
    if (state.fmt === "wide" && window.innerWidth <= 960) scale = Math.max(scale, 0.55);
    holder.setAttribute("data-w", w);
    holder.setAttribute("data-h", h);
    holder.style.transform = "scale(" + scale + ")";
    holder.style.width = (w * scale) + "px";
    holder.style.height = (h * scale) + "px";
  }
  function openSheet() {
    if (!state.selected.length) return;
    if (!state.fmt) state.fmt = window.innerWidth <= 960 ? "tall" : "wide";
    var inp = $("#sheet-title");
    inp.value = sheetTitle();
    $("#ovl").hidden = false;
    renderSheet();
    /* 手机上不自动聚焦标题框，免得一打开就弹出键盘 */
    if (window.innerWidth > 760) { inp.focus(); inp.select(); }
  }
  /* 按当前版式重画预览：改版式、改标题之后都走这里 */
  function renderSheet() {
    resetPNG();
    $("#sheet-holder").innerHTML = sheetHtml();
    $$("#ovl [data-fmt]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-fmt") === state.fmt ? "true" : "false"); });
    $("#ovl-hint").textContent = state.fmt === "tall" ? "竖版长图：在手机微信里不用放大就能看清。" : "横版对比表：一款一行、六类政策并排，适合在电脑上看和打印。";
    var body = $(".ovl-body");
    if (body) { body.scrollTop = 0; body.scrollLeft = 0; }
    fitSheet();
  }
  function closeSheet() { $("#ovl").hidden = true; }
  /* 手机上导出的图片直接摆进窗口（长按可保存）；改版式或改标题后换回可编辑的预览 */
  function showPNG(url) {
    var box = $("#png-holder"), img = new Image();
    img.src = url; img.alt = "分享表图片";
    box.innerHTML = ""; box.appendChild(img);
    box.style.width = $("#sheet-holder").style.width;   /* 和预览表一样宽 */
    box.hidden = false; $("#sheet-holder").hidden = true;
    $("#ovl-hint").textContent = state.fmt === "tall" ? "长按图片，可以保存到手机或转发给朋友。" : "长按图片，可以保存到手机或转发给朋友；图片可以左右滑动查看。";
    var body = $(".ovl-body");
    if (body) { body.scrollTop = 0; body.scrollLeft = 0; }
  }
  function resetPNG() {
    var box = $("#png-holder");
    if (box.hidden) return;
    box.hidden = true; box.innerHTML = "";
    $("#sheet-holder").hidden = false;
  }

  /* ---------- 导出 ---------- */
  function download(url, name) {
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }
  function downloadBlob(text, name, mime) {
    var u = URL.createObjectURL(new Blob([text], { type: mime || "text/plain;charset=utf-8" }));
    download(u, name);
    setTimeout(function () { URL.revokeObjectURL(u); }, 3000);
  }
  function isBlank(ctx, c) {
    var d = ctx.getImageData(0, 0, c.width, c.height).data, dark = 0;
    for (var i = 0; i < d.length; i += 4 * 97) { if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) dark++; if (dark > 20) return false; }
    return true;
  }
  /* 图片最多画到约 1200 万像素：先按 2 倍，放不下退到 1.5 倍、1 倍，再放不下就不出图 */
  function pngScale(w, h) {
    var lim = 12000000, cands = [2, 1.5, 1];
    for (var i = 0; i < cands.length; i++) if (w * h * cands[i] * cands[i] <= lim && h * cands[i] <= 16000) return cands[i];
    return 0;
  }
  /* 把分享表序列化成 SVG 再画到画布上。SVG 按 XML 读，所以表要用 XMLSerializer 序列化（col 这类空标签会自动闭合），
     直接取 outerHTML 会因为 <col> 没闭合而整张图失败。表里不能有外部资源。 */
  function exportPNG(sheet, name) {
    var holder = sheet.parentNode, s;
    var w = sheet.offsetWidth || parseInt(holder.getAttribute("data-w"), 10) || 0;   /* 手机上出过图后预览是藏起来的，尺寸从上次记下的读 */
    var h = sheet.offsetHeight || parseInt(holder.getAttribute("data-h"), 10) || 0;
    if (!w || !h) { toast("没有可导出的内容。"); return; }
    s = pngScale(w, h);
    if (!s) { toast("这张图太长，一张图片放不下。少选几款，或改用“导出 PDF”。"); return; }
    var css = document.getElementById("sheet-css").textContent;
    var xhtml = typeof XMLSerializer === "function" ? new XMLSerializer().serializeToString(sheet) : '<div xmlns="http://www.w3.org/1999/xhtml">' + sheet.outerHTML + "</div>";
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">' +
      "<style>" + css + "</style>" +
      '<foreignObject width="100%" height="100%">' + xhtml + "</foreignObject></svg>";
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement("canvas");
        c.width = Math.round(w * s); c.height = Math.round(h * s);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        if (isBlank(ctx, c)) { toast("这张图没有生成出来，请改用“导出 PDF”。"); return; }
        var url = c.toDataURL("image/png"), phone = window.innerWidth <= 760;
        /* 手机浏览器常常并不真的“下载”：把生成的图片直接摆进窗口，长按就能保存或转发 */
        if (phone) showPNG(url);
        download(url, name + ".png");
        toast(phone ? "图片已生成，长按图片可保存或转发。" : "图片已下载。");
      } catch (e) { toast("导出图片失败，请改用“导出 PDF”。"); }
    };
    img.onerror = function () { toast("导出图片失败，请改用“导出 PDF”。"); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
  function printSheet(sheet) {
    $("#page-rule").textContent = "@page { size: A4 " + (sheet.classList.contains("is-tall") ? "portrait" : "landscape") + "; margin: 10mm; }";
    $("#print-root").innerHTML = sheet.outerHTML;
    document.documentElement.classList.add("printing-sheet");
    toast("在打印窗口里选“存储为 PDF”。");
    setTimeout(function () { window.print(); }, 350);
  }
  function copyText(text, ok) {
    function legacy() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.left = "-9999px";
      document.body.appendChild(ta); ta.select();
      var done = false;
      try { done = document.execCommand("copy"); } catch (e) { done = false; }
      document.body.removeChild(ta);
      toast(done ? ok : "复制没有成功，请手动选择文字复制。");
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { toast(ok); }, legacy);
    else legacy();
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
  }

  /* ---------- 版本、路由、整体渲染 ---------- */
  /* 2026-12-08 起只有一个版本（内部版全功能），data-view-btn / 对外版的切换随用户要求去掉；isClient() 恒为假 */
  function setVersion(v) {
    state.version = "internal";
    document.documentElement.setAttribute("data-view", "internal");
  }
  function renderAll() {
    if (state.tab === "sel" && !state.selected.length) state.tab = "all";
    renderTree(); renderHead(); renderMain();
  }
  function parseHash() {
    var p = (location.hash || "").replace(/^#\/?/, "").split("/");
    if (p[0] === "models") return { view: "table", brand: "all", camp: "all", id: null };   /* 总表；不带路径（#/）是封面 */
    if (p[0] === "cat" && D.types[p[1]]) return { view: "cat", brand: "all", camp: "all", id: p[1] };   /* 类别汇总页 */
    if (p[0] === "brand" && brand(p[1])) return { view: "table", brand: p[1], camp: "all", id: null };
    if (p[0] === "model" && model(p[1])) return { view: "detail", brand: "all", camp: "all", id: p[1] };
    if (p[0] === "camp" && camp(p[1])) return { view: "table", brand: "all", camp: p[1], id: null };
    return { view: "cover", brand: "all", camp: "all", id: null };
  }
  function onRoute() {
    var prev = state.route, r = parseHash();
    if (prev.view === "table" && r.view === "detail") {
      var sc0 = $(".panel-scroll");
      state.backScroll = sc0 ? sc0.scrollTop : 0;
      try { sessionStorage.setItem("pr-nav", "1"); } catch (e) {}
    }
    state.route = r; state.formOpen = null; state.editId = null;
    if (r.brand !== "all") state.open[r.brand] = true;
    if (r.view === "detail") state.open[model(r.id).brand] = true;
    renderAll();
    if (r.view === "table" && prev.view === "detail") { var sc1 = $(".panel-scroll"); if (sc1) sc1.scrollTop = state.backScroll; }
  }
  function goBack() {
    var flag = "";
    try { flag = sessionStorage.getItem("pr-nav") || ""; sessionStorage.removeItem("pr-nav"); } catch (e) {}
    if (flag && history.length > 1) history.back(); else location.hash = "#/models";
  }
  function setTab(name) {
    if (name === "sel" && !state.selected.length) return;
    if (state.tab === name) return;
    state.tab = name;
    renderHead(); renderMain();
    var b = $('.tabs [aria-selected="true"]');
    if (b && window.innerWidth > 760) b.focus();   /* 键盘操作时焦点跟着页签走；触屏上不必，免得多点一下 */
  }
  function setQuery(v) {
    state.q = norm(v);
    $("#q-clear").hidden = !state.q;
    /* 搜索是跨品牌、跨阵营的：正看着某个品牌或阵营时，先回总表 */
    if (state.q && (state.route.view !== "table" || state.route.brand !== "all" || state.route.camp !== "all")) { location.hash = "#/models"; return; }
    renderAll();
  }
  function clearQuery() { $("#q").value = ""; setQuery(""); $("#q").focus(); }

  /* ---------- 事件 ---------- */
  function init() {
    loadManual(); loadUI();
    var asof = $("#asof");
    asof.textContent = D.asOf; asof.setAttribute("datetime", D.asOf);
    setVersion("internal");
    onRoute();

    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tab],[data-clear-sel],[data-caret],[data-open-sheet],[data-table-copy],[data-exp],[data-fmt],[data-form],[data-cancel],[data-edit],[data-del],[data-backup],[data-back],[data-clear-q],[data-clear-only],[data-more],[data-cat],[data-cover-cat],#q-clear");
      /* 点在勾选框周围的空白上也算点勾选框（手机上指头按不准 20 像素的小方块） */
      var cell = e.target.closest("td.c-sel");
      if (cell) {
        var box = cell.querySelector("input");
        if (box && e.target !== box) { box.checked = !box.checked; box.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      if (!t) return;
      var act, rec, node;
      if (t.hasAttribute("data-tab")) setTab(t.getAttribute("data-tab"));
      else if (t.hasAttribute("data-cat")) {                 /* 表头点类别：该类别有信息的品牌、车型排前面；再点恢复 */
        var catt = t.getAttribute("data-cat");
        state.sortCol = state.sortCol === catt ? null : catt;
        renderMain(true);
      }
      else if (t.hasAttribute("data-cover-cat")) {           /* 封面点某一类：进这一类的汇总页（整体都有哪些） */
        location.hash = "#/cat/" + t.getAttribute("data-cover-cat");
      }
      else if (t.hasAttribute("data-fmt")) { state.fmt = t.getAttribute("data-fmt"); renderSheet(); }
      else if (t.hasAttribute("data-clear-sel")) { applySelection([]); renderMain(); toast("已清除全部勾选。"); }
      else if (t.hasAttribute("data-caret")) {
        var bid = t.getAttribute("data-caret");
        state.open[bid] = !state.open[bid];
        renderTree();
        var car = $('.caret[data-caret="' + bid + '"]');
        if (car) car.focus();
      }
      else if (t.hasAttribute("data-open-sheet")) openSheet();
      else if (t.hasAttribute("data-table-copy")) copyText(tableText(listModels()), "已复制当前列出的 " + listModels().length + " 款，可以直接粘贴到 Excel 或文档里。");
      else if (t.hasAttribute("data-exp")) {
        act = t.getAttribute("data-exp");
        node = $("#sheet-holder").firstElementChild;
        if (act === "close") closeSheet();
        else if (!node) toast("没有可输出的内容。");
        else if (act === "png") exportPNG(node, fileTitle());
        else if (act === "pdf") printSheet(node);
        else if (act === "copy") copyText(tableText(selectedModels()), "已复制 " + state.selected.length + " 款车型的表格。");
      }
      else if (t.hasAttribute("data-form")) { state.formOpen = t.getAttribute("data-form"); state.editId = null; renderMain(true); focusForm(); }
      else if (t.hasAttribute("data-cancel")) { state.formOpen = null; state.editId = null; renderMain(true); }
      else if (t.hasAttribute("data-more")) {          /* 卡片里收起的其余条目：就地展开、收起，不重画（不打断阅读位置） */
        var dx = t.closest(".d-b").querySelector(".d-extra");
        if (dx) { dx.hidden = !dx.hidden; t.textContent = dx.hidden ? "展开其余 " + dx.children.length + " 项" : "收起"; }
      }
      else if (t.hasAttribute("data-edit")) {
        var eid = t.getAttribute("data-edit");
        rec = null;
        state.manual.forEach(function (r) { if (r.id === eid) rec = r; });
        if (rec) { state.formOpen = rec.scope + "|" + rec.target + "|" + rec.type; state.editId = eid; renderMain(true); focusForm(); }
      }
      else if (t.hasAttribute("data-del")) {
        var did = t.getAttribute("data-del");
        if (window.confirm("删除这条人工填写的政策？")) {
          state.manual = state.manual.filter(function (r) { return r.id !== did; });
          toast(manualChanged() ? "已删除。" : "已删除，但浏览器不允许本地存储，重新打开页面后这条还会出现。");
        }
      }
      else if (t.hasAttribute("data-backup")) {
        if (t.getAttribute("data-backup") === "export") {
          if (!state.manual.length) toast("还没有人工填写的内容。");
          else downloadBlob(JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries: state.manual }, null, 1), "商务政策_人工填写备份.json", "application/json");
        } else $("#import-file").click();
      }
      else if (t.hasAttribute("data-back")) goBack();
      else if (t.hasAttribute("data-clear-q")) clearQuery();
      else if (t.hasAttribute("data-clear-only")) { state.only = false; renderAll(); }
      else if (t.id === "q-clear") clearQuery();
    });

    document.addEventListener("submit", function (e) {
      if (e.target && e.target.classList && e.target.classList.contains("mform")) { e.preventDefault(); onSubmit(e.target); }
    });

    document.addEventListener("change", function (e) {
      var el = e.target;
      if (!el) return;
      if (el.classList.contains("sel-model")) { var tr = el.closest("tr[data-id]"); if (tr) toggleSel(tr.getAttribute("data-id"), el.checked); }
      else if (el.classList.contains("sel-brand")) selectListed(listModels().filter(function (m) { return m.brand === el.getAttribute("data-bid"); }), el.checked);
      else if (el.id === "sel-all") selectListed(listModels(), el.checked);
      else if (el.id === "only") { state.only = el.checked; renderAll(); $("#only").focus(); }
      else if (el.name === "type" && el.form && el.form.elements.value) el.form.elements.value.placeholder = valuePh(el.value);
      else if (el.id === "import-file") importFile(el);
    });

    var composing = false, timer = null, q = $("#q");
    q.addEventListener("compositionstart", function () { composing = true; });
    q.addEventListener("compositionend", function () { composing = false; clearTimeout(timer); setQuery(q.value); });
    q.addEventListener("input", function (e) {
      if (composing || e.isComposing) return;
      clearTimeout(timer);
      timer = setTimeout(function () { setQuery(q.value); }, 120);
    });
    $("#sheet-title").addEventListener("input", function () {
      state.sheetTitle = this.value.trim();
      resetPNG();
      var h = $(".sheet .sh-title");
      if (h) h.textContent = sheetTitle();
      fitSheet();
    });

    document.addEventListener("keydown", function (e) {
      var el = e.target, typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || "") || el.isContentEditable);
      if (e.key === "/" && !typing) { e.preventDefault(); q.focus(); return; }
      if (e.key !== "Escape") return;
      if (!$("#ovl").hidden) closeSheet();
      else if (document.activeElement === q && q.value) clearQuery();
    });

    window.addEventListener("resize", function () { if (!$("#ovl").hidden) fitSheet(); });
    window.addEventListener("hashchange", onRoute);
    window.addEventListener("afterprint", function () { document.documentElement.classList.remove("printing-sheet"); });
  }

  /* ---------- 其余品牌的车系清单（data/autohome-lineups.json）----------
   * 汽车之家“车型大全”的在售车系，只给还没采集政策的品牌（brands.js 里 pending）搭骨架用：一款一行、六类政策空着，标“待采集”。
   * 已有官网清单的品牌不并进来，仍用 lineups.js 里的官方车型。 */
  function buildExtra(data) {
    var seen = {};
    D.models.forEach(function (m) { seen[m.id] = 1; });
    (data.brands || []).forEach(function (x) {
      var b = null;
      D.brands.forEach(function (o) { if (o.ah === x.id) b = o; });
      if (!b || !b.pending || x.error) return;
      var groups = [];
      (x.fcts || []).forEach(function (f) {
        if (!f.series.length) return;
        groups.push(f.name);
        f.series.forEach(function (s) {
          var id = "ah-" + s.id;
          if (seen[id]) return;
          seen[id] = 1;
          D.models.push({
            id: id, brand: b.id, name: s.name, price: s.price, group: f.name, level: s.level || "", energy: s.energy || "",
            url: AH_URL + "series-" + s.id + ".html", pending: true, ah: s.id,
            policies: [], bundles: [], matrixTodo: [], history: [], issues: [], updated: data.fetchedAt || "", listed: true
          });
        });
      });
      b.groups = groups;
    });
  }
  /* ---------- 采集到的政策挂到车型上 ----------
   * data/collected.json（tools/build_collected.py 生成）：models 里每款车的 policies（官网的 A 级 + 经销商挂牌的 B 级）、
   * 官网车型页地址；brands 里是“查过”的品牌。挂上政策的车型不再是“待采集”；查过的品牌里没采到政策的车型显示“官网未列”。 */
  function applyCollected(C) {
    if (!C || !C.models) return;
    if (C.asOf && C.asOf > D.asOf) D.asOf = C.asOf;   /* 页眉的“数据截至”跟着最新一次采集走 */
    var byId = {};
    D.models.forEach(function (m) { byId[m.id] = m; });
    Object.keys(C.sources || {}).forEach(function (k) { D.sources[k] = C.sources[k]; });
    /* 人工整理文件里按品牌通用写的政策（问界推荐官、问界汽车积分）：同 policy-data.js 的 brandPolicies，每款问界自动带上 */
    Object.keys(C.brandPolicies || {}).forEach(function (k) {
      D.brandPolicies[k] = (D.brandPolicies[k] || []).concat((C.brandPolicies[k] || []).filter(function (p) { return D.types[p.type] && p.value; }).map(clone));
    });
    Object.keys(C.models || {}).forEach(function (k) {
      var m = byId[k], c = C.models[k], pols = (c.policies || []).filter(function (p) { return D.types[p.type] && p.value; });
      if (!m || !pols.length) return;
      /* 手写的“待确认”条目（媒体报道、预售期信息）里，官网数据没覆盖到的类别留着：ES8 采到了电池租用服务，焕新礼金券的报道还在 */
      (m.policies || []).forEach(function (p) {
        if (p.status === "todo" && !pols.some(function (q) { return q.type === p.type && q.status === "active"; }) && !pols.some(function (q) { return q.type === p.type && q.value === p.value; })) pols.push(clone(p));
      });
      m.policies = pols.map(clone);
      if (c.official) m.official = { label: brand(m.brand).name + "官网车型页", url: c.official };
      if (c.perkNote) m.perkNote = c.perkNote;
      m.pending = false;
      m.updated = C.asOf || m.updated;
    });
    Object.keys(C.brands || {}).forEach(function (bid) {
      var b = D.brands.filter(function (x) { return x.id === bid; })[0];
      if (!b || !b.pending) return;
      b.pending = false;
      modelsOf(bid).forEach(function (m) { m.pending = false; });
    });
    var left = D.brands.filter(function (b) { return b.pending; }).length;
    applyValidity(C);
    D.notes.method = (D.notes.method || []).map(function (s) {
      return s.indexOf("其余 ") ? s : "其余品牌的车系清单来自汽车之家“车型大全”（" + (C.fetchedAt || "2026-12-07") + " 采集）。已查 " + (D.brands.length - left) + " 个品牌：官网政策由脚本抓取，经销商挂牌来自汽车之家（北京等地门店自己发布的报价）；还有 " +
        left + " 个品牌没查，页面上标“待采集”、排在后面。";
    });
  }
  /* 奔驰：官网购车方案页的脚注里的有效期。collected.json 里按官网车型页路径记（site:suv/glc-l），这里挂到同一路径的车型上；
   * 政策本身仍是 lineups.js 里人工整理的那一份，这里只补日期（见 withValidity） */
  var BENZ_URL = "https://www.mercedes-benz.com.cn/vehicles/";
  function span(s) {            /* “2026-10-01 至 2026-12-31” 写成 “2026-10-01 至 12-31”，同一年只写一次年份 */
    var p = String(s || "").split(" 至 ");
    return p.length === 2 && p[0].slice(0, 5) === p[1].slice(0, 5) ? p[0] + " 至 " + p[1].slice(5) : s;
  }
  function applyValidity(C) {
    var byPath = {};
    D.models.forEach(function (m) { if (m.url && m.url.indexOf(BENZ_URL) === 0) byPath[m.url.slice(BENZ_URL.length).replace(/\.html$/, "").toLowerCase()] = m; });
    Object.keys(C.models || {}).forEach(function (k) {
      if (k.indexOf("site:") !== 0) return;
      var m = byPath[k.slice(5)], c = C.models[k];
      if (!m || !c.until) return;
      m.validity = { until: span(c.until), insurance: span(c.untilInsurance) };
    });
  }
  var LINEUP_FILE = "data/autohome-lineups.json";
  var COLLECT_FILE = "data/collected.json";
  var HIDDEN_FILE = "data/hidden/brands.json";
  /* 隐藏的品牌（data/hidden/brands.json）：官网还没有查到现行政策的先不上站点，以后补了源再回来 */
  function applyHidden(H) {
    if (!H || !H.brands || !H.brands.length) return;
    var hide = {};
    H.brands.forEach(function (x) { hide[x.id] = 1; });
    D.brands = D.brands.filter(function (b) { return !hide[b.id]; });
    D.models = D.models.filter(function (m) { return !hide[m.brand]; });
  }
  function boot() {
    var lineup = null, collected = null, hidden = null, left = 3;
    function done() {
      if (--left) return;
      if (lineup) buildExtra(lineup);
      applyCollected(collected);
      applyHidden(hidden);
      orderAll(); init();
    }
    function grab(url, keep) {
      var x = new XMLHttpRequest();
      x.open("GET", url, true);
      x.onload = function () {
        if (x.status && x.status >= 400) { if (url === LINEUP_FILE) loadFailed = true; }   /* 直接双击打开网页（file://）时有的浏览器给 0，有的直接报错，都按没读到处理 */
        else { try { keep(JSON.parse(x.responseText)); } catch (e) { if (url === LINEUP_FILE) loadFailed = true; } }
        done();
      };
      x.onerror = function () { if (url === LINEUP_FILE) loadFailed = true; done(); };
      x.send();
    }
    grab(LINEUP_FILE, function (d) { lineup = d; });
    grab(COLLECT_FILE, function (d) { collected = d; });
    grab(HIDDEN_FILE, function (d) { hidden = d; });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

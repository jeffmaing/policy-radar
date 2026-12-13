/* 汽车行业商务政策情报平台 · 页面逻辑（第一阶段：行业总览）
 * 所有指标都来自 engine/metrics.js，页面只负责排布和交互，不自己算覆盖率；洞察来自 engine/insights.js。
 * 结构：左侧导航 → 地址栏里带筛选条件（可以后退、可以分享）→ 读 data/site.json → 各区块渲染 → 抽屉、提示、导出。 */
(function () {
  "use strict";
  var M = window.BIMetrics, I = window.BIInsights;
  var SITE = "../#/models";                                /* 现有的政策速览表（品牌页、车型详情、分享表都在那边） */
  var DOCS = "https://github.com/jeffmaing/policy-radar/tree/main/bi/docs";
  var SEG_COLOR = { 新能源: "var(--nev)", 合资: "var(--jv)", 豪华: "var(--premium)", 自主: "var(--own)" };
  var SCENE_DEF = { new: "下订、提车阶段的优惠和赠送", repurchase: "老车主复购、增购", referral: "老客户推荐新客户，推荐人、被推荐人各得什么", finance: "贷款及金融购车方案", tradein: "旧车置换购车补贴", points: "积分发放及相关会员权益" };
  var FORM_DEF = { cash: "尾款减免、限时价、现金红包", tradein: "旧车换购补贴", finance: "0 息、低息、贴息（也含常规贷款产品，不一定是让利）", equip: "选装、车色、套装、精品", service: "质保、保养、流量、充电、智驾软件等", points: "购车或会员积分" };
  var BASIS_SCENE = "该场景至少有一条官方现行政策的车型数 ÷ 范围内全部车型数";
  var BASIS_FORM = "官方政策里给了这种形态的车型数 ÷ 范围内有官方公示的车型数（形态可以重叠）";
  var BASIS_INDEX = "板块覆盖率 ÷ 行业覆盖率 × 100，行业 = 100；只说明是行业平均的多少倍，不是竞争力高低";
  var NAV = [
    { title: "行业洞察", items: [{ t: "行业总览", on: true }, { t: "四大板块对比", stage: 2 }, { t: "行业销售政策结构", stage: 2 }, { t: "行业差异化发现", stage: 3 }] },
    { title: "专题研究", items: [{ t: "新购与价格竞争", stage: 2 }, { t: "金融政策", stage: 2 }, { t: "置换与客户争夺", stage: 2 }, { t: "再购、推荐及积分", stage: 2 }, { t: "配置与用车服务", stage: 2 }, { t: "销量与商务政策关系", stage: 2 }, { t: "政策变化监测", stage: 4 }] },
    { title: "竞争分析", items: [{ t: "品牌策略画像", stage: 3 }, { t: "多品牌对标", stage: 3 }, { t: "品牌排行榜", stage: 3 }, { t: "差异化政策案例库", stage: 3 }] },
    { title: "数据查询", items: [{ t: "品牌查询", href: SITE }, { t: "车型查询", href: SITE }, { t: "多车型对比", href: SITE }, { t: "政策明细", href: SITE }, { t: "数据质量", stage: 4 }, { t: "数据更新", stage: 4 }] }
  ];
  var STAGE = { 2: "阶段二", 3: "阶段三", 4: "阶段四" };
  var state = { segment: null, brand: null, src: "official", view: "rate" };
  var db = null, model = null, DATE = "", main, tt, drawerBox, drawerBody, drawerTitle, drawerCur = null, lastStats = null;

  /* ---------- 小工具 ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(s, r) { return (r || document).querySelector(s); }
  function n(x) { return x == null ? "—" : String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function pct(r) { return r == null ? "—" : Math.round(r * 1000) / 10 + "%"; }
  function ix(r) { return r == null ? "—" : String(Math.round(r)); }
  function cut(s, k) { s = String(s || ""); return s.length > k ? s.slice(0, k - 1) + "…" : s; }
  function today() { var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  function plusDays(iso, k) { var d = new Date(iso + "T00:00:00"), p = function (x) { return (x < 10 ? "0" : "") + x; }; d.setDate(d.getDate() + k); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  function flt() { return { segment: state.brand ? null : state.segment, brand: state.brand }; }
  function linked(p) { return (model.polVeh[p.id] || []).length; }
  function segOfPolicy(p) { return model.brand[p.brand_id].segment; }
  function formName(id) { return model.formName[id] || "其他"; }
  function tip(o) { return ' data-tt="' + esc(JSON.stringify(o)) + '"'; }
  var indCache = null;
  function ind0() { return indCache || (indCache = M.fullStats(model, {})); }      /* 行业基准：同一个页面里反复要用，算一次就够 */
  function toast(msg) {
    var el = document.createElement("div"); el.className = "toast"; el.textContent = msg; document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2600);
  }

  /* ---------- 地址栏：筛选条件放在地址里 ---------- */
  function readHash() {
    var h = location.hash.replace(/^#\/?/, ""), parts = h.split("?"), q = {};
    (parts[1] || "").split("&").forEach(function (kv) { var p = kv.split("="); if (p[0]) q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ""); });
    state.brand = q.brand && model.brand[q.brand] ? q.brand : null;
    state.segment = !state.brand && M.SEGMENTS.indexOf(q.segment) >= 0 ? q.segment : null;
    state.src = q.src === "any" ? "any" : "official";
    state.view = q.view === "index" ? "index" : "rate";
  }
  function writeHash() {
    var q = [];
    if (state.brand) q.push("brand=" + encodeURIComponent(state.brand));
    else if (state.segment) q.push("segment=" + encodeURIComponent(state.segment));
    if (state.src !== "official") q.push("src=" + state.src);
    if (state.view !== "rate") q.push("view=" + state.view);
    var h = "#/overview" + (q.length ? "?" + q.join("&") : "");
    if (location.hash === h) render(); else location.hash = h;
  }
  function scopeLabel() { return state.brand ? model.brand[state.brand].name : state.segment || "整体"; }

  /* ---------- 导航 ---------- */
  function renderNav() {
    var html = '<a class="nav-brand" href="#/overview">汽车行业商务政策<br>情报平台</a><div class="nav-scroll">';
    NAV.forEach(function (g) {
      html += '<div class="nav-group"><h6>' + g.title + "</h6>";
      g.items.forEach(function (it) {
        if (it.on) html += '<a class="nav-item is-on" href="#/overview">' + it.t + "</a>";
        else if (it.href) html += '<a class="nav-item" href="' + it.href + '" target="_blank" rel="noopener">' + it.t + "</a>";
        else html += '<button type="button" class="nav-item is-todo" data-todo="' + it.stage + '">' + it.t + "<em>" + STAGE[it.stage] + "</em></button>";
      });
      html += "</div>";
    });
    $("#sidenav").innerHTML = html + "</div>";
  }

  /* ---------- 各区块 ---------- */
  function headHtml(st) {
    var b = state.brand;
    return '<div class="page-head"><div><h1>行业总览' + (b || state.segment ? '<span> · ' + esc(scopeLabel()) + "</span>" : "") + "</h1>" +
      '<p class="page-q">回答什么：整个行业现在主要靠什么销售政策推动成交？资源集中在成交端还是老客户经营？各板块差在哪里？</p></div></div>';
  }
  function filtersHtml() {
    var brands = M.brandStats(model, state.segment ? { segment: state.segment } : {}).slice().sort(function (a, b) { return (b.monthly_sales || 0) - (a.monthly_sales || 0); });
    var opts = '<option value="">全部品牌</option>';
    brands.forEach(function (b) { opts += '<option value="' + b.brand_id + '"' + (state.brand === b.brand_id ? " selected" : "") + ">" + esc(b.name) + " · " + b.segment + "（" + b.coverage.vehicles + " 款）</option>"; });
    var segOpts = '<option value="">全部板块</option>' + M.SEGMENTS.map(function (s) {
      return '<option value="' + s + '"' + (state.segment === s ? " selected" : "") + ">" + s + "</option>";
    }).join("");
    var on = !!(state.brand || state.segment);
    return '<div class="filters">' +
      '<div class="f"><label>数据日期</label><div class="f-v">' + esc(DATE) + '（现行政策截面）</div></div>' +
      '<div class="f"><label for="f-seg">板块</label><select id="f-seg" class="sel">' + segOpts + '</select></div>' +
      '<div class="f"><label for="f-brand">品牌</label><select id="f-brand" class="sel">' + opts + '</select></div>' +
      '<div class="f"><label>成交 / 存量两组的口径</label><div class="segc"><button type="button" data-src="official"' + (state.src === "official" ? ' class="on"' : "") + ">只看官方公示</button>" +
      '<button type="button" data-src="any"' + (state.src === "any" ? ' class="on"' : "") + ">算上门店挂牌</button></div></div>" +
      (on ? '<button type="button" class="btn" data-clear>清除筛选</button>' : "") +
      '<div class="f-right"><button type="button" class="btn" data-export>导出当前数据（CSV）</button></div></div>';
  }
  function kpiHtml(st) {
    var c = st.coverage, g = st.groups, any = state.src === "any";
    function card(label, val, unit, sub, bar, open, tipObj) {
      return '<button type="button" class="kpi" data-open="' + open + '"' + tip(tipObj) + '><div class="kpi-l">' + label + '</div><div class="kpi-v"><span class="kpi-n num">' + val + '</span><span class="kpi-u">' + unit + "</span></div>" +
        '<div class="kpi-s">' + sub + "</div>" + (bar ? '<div class="kpi-bar">' + bar + "</div>" : "") + "</button>";
    }
    function bar(w, cls) { return w > 0 ? '<i class="' + cls + '" style="width:' + (w * 100).toFixed(2) + '%"></i>' : ""; }
    var d = any ? { official: g.deal.any, official_rate: g.deal.visible_rate } : g.deal, r = any ? { official: g.retain.any, official_rate: g.retain.visible_rate } : g.retain;
    var dLabel = any ? "即时成交覆盖（含门店挂牌）" : "即时成交覆盖率", rLabel = any ? "存量经营覆盖（含门店挂牌）" : "存量经营覆盖率";
    return '<div class="kpis">' +
      card("在售车型", n(c.vehicles), "款", c.brands + " 个品牌 · 有官方公示 " + n(c.official) + " 款 · 只有门店挂牌 " + n(c.dealer_only) + " 款", "", "coverage",
        { name: "在售车型数", value: n(c.vehicles) + " 款", detail: c.brands + " 个品牌", basis: "按车型 ID 去重", date: DATE }) +
      card("官方公示覆盖率", pct(c.official_rate), "", n(c.official) + " / " + n(c.vehicles) + " 款车型", bar(c.official_rate, "b-off"), "coverage",
        { name: "官方公示覆盖率", value: pct(c.official_rate), num: n(c.official), den: n(c.vehicles), basis: "有官方来源现行政策的车型数 ÷ 全部车型数", date: DATE }) +
      card("综合政策可见率", pct(c.visible_rate), "", n(c.visible) + " / " + n(c.vehicles) + " 款车型", bar(c.official_rate, "b-off") + bar(c.dealer_only_rate, "b-dl"), "coverage",
        { name: "综合政策可见率", value: pct(c.visible_rate), num: n(c.visible), den: n(c.vehicles), basis: "有官方政策或门店挂牌政策的车型数 ÷ 全部车型数", date: DATE }) +
      card(dLabel, pct(d.official_rate), "", n(d.official) + " / " + n(c.vehicles) + " 款 · 新购权益、金融方案、置换补贴至少一样", bar(d.official_rate, "b-off") + (any ? "" : bar(g.deal.visible_rate - g.deal.official_rate, "b-dl")), "group:deal",
        { name: dLabel, value: pct(d.official_rate), num: n(d.official), den: n(c.vehicles), basis: "至少有一条组内" + (any ? "官方或门店挂牌" : "官方") + "现行政策的车型数 ÷ 全部车型数（按车型去重）", date: DATE }) +
      card(rLabel, pct(r.official_rate), "", n(r.official) + " / " + n(c.vehicles) + " 款 · 再购权益、好友推荐、会员积分至少一样", bar(r.official_rate, "b-off") + (any ? "" : bar(g.retain.visible_rate - g.retain.official_rate, "b-dl")), "group:retain",
        { name: rLabel, value: pct(r.official_rate), num: n(r.official), den: n(c.vehicles), basis: "至少有一条组内" + (any ? "官方或门店挂牌" : "官方") + "现行政策的车型数 ÷ 全部车型数（按车型去重）", date: DATE }) +
      "</div>";
  }

  /* 核心发现：先每条规则取一条，再按重要程度补满 */
  function pickInsights(list, k) {
    var out = [], rules = {};
    list.forEach(function (o) { if (!rules[o.rule]) { rules[o.rule] = 1; out.push(o); } });
    list.forEach(function (o) { if (out.length < k && out.indexOf(o) < 0) out.push(o); });
    return out.slice(0, k);
  }
  function drillAttrs(ins) {
    var d = ins.drill || {}, a;
    if (d.type === "scene" || d.type === "form" || d.type === "brand") a = 'data-open="' + d.type + ":" + d.id + '"' + (d.segment && !state.segment ? ' data-ctx="' + d.segment + '"' : "");
    else if (d.type === "expiry") a = 'data-open="expiry"';
    else a = 'data-open="source"';
    return a;
  }
  function insightsHtml() {
      if (state.brand) return '<section class=”card col-12”><div class=”card-h”><div><h2 class=”card-t”>核心发现</h2></div></div><p class=”card-sub”>洞察按行业和板块识别。单个品牌的发现放在“品牌策略画像”页（第三阶段）。</p></section>';
    var r = I.build(M, model, flt(), today()), list = pickInsights(r.insights, 5);
    var html = '<section class="card col-12"><div class="card-h"><div><h2 class="card-t">核心发现</h2><p class="card-q">自动识别，每条都能点回具体数据；解释只写“可能反映”，不下因果。</p></div><span class="card-sub">共识别 ' + r.insights.length + ' 条，先列 ' + list.length + " 条</span></div><div class=\"insights\">";
    list.forEach(function (o, i) {
      var who = (o.related_brands || []).slice(0, 5).map(function (b) { return '<a href="#/overview" data-open="brand:' + b.id + '">' + esc(b.name) + "</a>"; }).join("");
      html += '<article class="insight"><div class="ins-no">' + (i < 9 ? "0" : "") + (i + 1) + '</div><div class="ins-body"><h3>' + esc(o.title) + "</h3><p>" + esc(o.fact) + "</p>" +
        (o.benchmark ? '<p class="cmp">' + esc(o.benchmark) + "</p>" : "") +
        (o.interpretation || o.limitations ? '<details class="method"><summary>怎么理解、有什么限制</summary>' + (o.interpretation ? "<p>" + esc(o.interpretation) + "</p>" : "") + (o.limitations ? '<p class="lim">限制：' + esc(o.limitations) + "</p>" : "") + "</details>" : "") +
        '<div class="ins-foot"><span class="who">' + (who ? "涉及品牌：" + who : "") + "</span>" +
        (o.drill ? '<button type="button" class="btn btn-sm" ' + drillAttrs(o) + ">看数据</button>" : "") + "</div></div></article>";
    });
    return html + "</div></section>";
  }

  function barsHtml(st) {
    var c = st.coverage, html = '<div class="legend"><span><i class="lg-off"></i>官方公示</span><span><i class="lg-dl"></i>只有门店挂牌</span></div><div class="bars">';
    [["即时成交及客户转化", M.DEAL], ["存量客户经营", M.RETAIN]].forEach(function (g) {
      html += '<div class="bar-grp">' + g[0] + "</div>";
      st.scenes.filter(function (s) { return g[1].indexOf(s.id) >= 0; }).sort(function (a, b) { return b.official_rate - a.official_rate; }).forEach(function (s) {
        html += '<button type="button" class="bar-row" data-open="scene:' + s.id + '"' + tip({ name: s.name + " · 官方覆盖率", value: pct(s.official_rate), num: n(s.official) + " 款", den: n(c.vehicles) + " 款", any: "含门店挂牌 " + pct(s.visible_rate) + "（" + n(s.any) + " 款）", basis: BASIS_SCENE, date: DATE }) + ">" +
          '<span class="bar-l">' + s.name + '</span><span class="bar-track"><i class="b-off" style="width:' + (s.official_rate * 100).toFixed(2) + '%"></i><i class="b-dl" style="left:' + (s.official_rate * 100).toFixed(2) + "%;width:" + ((s.visible_rate - s.official_rate) * 100).toFixed(2) + '%"></i></span>' +
          '<span class="bar-val"><b>' + pct(s.official_rate) + "</b><small>" + n(s.official) + " / " + n(c.vehicles) + ' 款 · 含门店 ' + pct(s.visible_rate) + "</small></span></button>";
      });
    });
    html += "</div>";
    return '<section class="card col-7"><div class="card-h"><div><h2 class="card-t">六类场景：官方覆盖率排名</h2><p class="card-q">哪些场景公开得最广；资源压在成交端还是存量端。</p></div></div>' + html +
      '<details class="method"><summary>怎么算的、能得出什么</summary><p><b>算法：</b>' + BASIS_SCENE + "；浅橙是只靠门店挂牌才看得到的车型。</p><p><b>能得出：</b>哪类政策公开得更普遍、两组之间的差距。</p><p><b>不能得出：</b>力度大小、实际成交条件。再购、推荐、积分很多品牌只在 App 里发，公开渠道的数偏低。</p></details></section>";
  }
  function formsHtml(st) {
    var c = st.coverage, html = '<div class="bars">';
    st.forms.slice().sort(function (a, b) { return b.rate - a.rate; }).forEach(function (f) {
      html += '<button type="button" class="bar-row" data-open="form:' + f.id + '"' + tip({ name: f.name + " · 形态覆盖率", value: pct(f.rate), num: n(f.vehicles) + " 款", den: n(c.official) + " 款有官方公示的车", any: f.brands + " 个品牌给了（普及率 " + pct(f.brand_penetration) + "）", basis: BASIS_FORM, date: DATE }) + ">" +
        '<span class="bar-l">' + f.name + '</span><span class="bar-track"><i class="b-one" style="width:' + (f.rate * 100).toFixed(2) + '%"></i></span>' +
        '<span class="bar-val"><b>' + pct(f.rate) + "</b><small>" + n(f.vehicles) + " / " + n(c.official) + " 款 · " + f.brands + " 个品牌</small></span></button>";
    });
    html += "</div>";
    return '<section class="card col-5"><div class="card-h"><div><h2 class="card-t">六种权益形态：给了什么</h2><p class="card-q">有官方公示的车型里，每种形态给了多少款。</p></div></div>' + html +
      '<details class="method"><summary>怎么算的、能得出什么</summary><p><b>算法：</b>' + BASIS_FORM + "，六项可以重叠、之和可超过 100%。</p><p><b>能得出：</b>行业更常用现金、金融，还是配置、服务、积分。</p><p><b>不能得出：</b>金额和力度。形态由关键词规则归类（抽查 120 条对 116 条）；金融方案里有常规贷款产品，置换补贴里有的是国家补贴。</p></details></section>";
  }
  /* 只在门店挂牌的车型最多的品牌，按款数排 */
  function dealerBrands(k) { return M.brandStats(model, {}).slice().sort(function (a, b) { return b.coverage.dealer_only - a.coverage.dealer_only; }).slice(0, k); }
  function dealerBrandItem(b) {
    return '<li><button type="button" class="d-item" data-open="brand:' + b.brand_id + '"><span class="d-n">' + esc(b.name) + '</span><span class="d-v">' + b.coverage.dealer_only + "<small>在售 " + b.coverage.vehicles + " 款</small></span>" +
      '<span class="d-mini"><i class="b-dl" style="width:' + (b.coverage.dealer_only / b.coverage.vehicles * 100).toFixed(1) + '%"></i></span></button></li>';
  }
  function sourceHtml() {
    var any = state.src === "any";
    var rows = [{ name: "整体", seg: null, st: M.fullStats(model, {}) }].concat(M.SEGMENTS.map(function (s) { return { name: s, seg: s, st: M.fullStats(model, { segment: s }) }; }));
    var html = '<div class="legend"><span><i class="lg-off"></i>有官方公示</span><span><i class="lg-dl"></i>只有门店挂牌</span><span><i class="lg-none"></i>没查到</span></div>';
    rows.forEach(function (r) {
      var c = r.st.coverage, on = (r.seg && r.seg === state.segment) || (r.seg && state.brand && model.brand[state.brand].segment === r.seg);
      html += '<button type="button" class="src-row' + (on ? " is-on" : "") + '" data-seg="' + (r.seg || "") + '"' + (r.seg ? ' style="--sc:' + SEG_COLOR[r.seg] + '"' : "") +
        tip({ name: r.name + " · 车型来源构成", value: "官方 " + pct(c.official_rate) + " · 只有门店 " + pct(c.dealer_only_rate) + " · 没查到 " + pct(c.none_rate), num: n(c.official) + " / " + n(c.dealer_only) + " / " + n(c.none_total) + " 款", den: n(c.vehicles) + " 款", basis: "三种车型状态互斥，合计等于全部车型", date: DATE }) + ">" +
        '<span class="src-l"' + (r.seg ? ' style="color:' + SEG_COLOR[r.seg] + '"' : "") + ">" + r.name + '</span><span class="src-track"><i class="s-off" style="width:' + (c.official_rate * 100).toFixed(2) + '%"></i><i class="s-dl" style="width:' + (c.dealer_only_rate * 100).toFixed(2) + '%"></i><i class="s-none" style="width:' + (c.none_rate * 100).toFixed(2) + '%"></i></span>' +
        "<span class=\"src-val\"><b>" + pct(c.official_rate) + "</b> · " + pct(c.dealer_only_rate) + " · " + pct(c.none_rate) + "</span></button>";
    });
    /* 下面两块小表：只在门店挂牌的车型占各板块多少；只在门店挂牌的车型最多的品牌 */
    var dlRows = M.SEGMENTS.map(function (s) { var v = M.fullStats(model, { segment: s }).coverage; return { name: s, seg: s, a: v.dealer_only, b: v.vehicles }; });
    dlRows.unshift({ name: "行业", seg: "", a: ind0().coverage.dealer_only, b: ind0().coverage.vehicles });
    var dlList = '<ul class="d-list">' + dlRows.map(function (x) {
      return '<li class="d-item static"><span class="d-n"' + (x.seg ? ' style="color:' + SEG_COLOR[x.seg] + '"' : "") + ">" + x.name + '</span><span class="d-v">' + pct(x.a / x.b) + "<small>" + x.a + " / " + x.b + " 款</small></span>" +
        '<span class="d-mini"><i class="b-dl" style="width:' + (x.b ? x.a / x.b * 100 : 0).toFixed(1) + '%"></i></span></li>';
    }).join("") + "</ul>";
    var dlBrandList = '<ul class="d-list">' + dealerBrands(6).map(dealerBrandItem).join("") + "</ul>";
    return '<section class="card col-5"><div class="card-h"><div><h2 class="card-t">官方与门店：车型的政策来源构成</h2><p class="card-q">厂家的权益设计（官方）和终端的促销表达（门店挂牌）是两套语言。</p></div></div>' + html +
      '<div class="src-cols"><div><div class="d-h">只在门店挂牌的车型<span>占该板块在售车型</span></div>' + dlList + "</div><div><div class=\"d-h\">只在门店挂牌的车型最多的品牌</div>" + dlBrandList + "</div></div>" +
      '<details class="method"><summary>怎么算的、能得出什么</summary><p><b>算法：</b>每款车按“有官方公示 / 只有门店挂牌 / 没查到”三选一。点一行可以只看那个板块。</p><p><b>能得出：</b>哪些板块的政策主要靠门店发布。</p><p><b>不能得出：</b>全国终端行情。门店挂牌只取了北京等地部分门店，是抽样；没查到不等于品牌没给。</p></details></section>';
  }
  function matrixHtml(st) {
    var ind = M.fullStats(model, {}), any = state.src === "any";
    /* 选了品牌时，品牌自己的数单独占一列，板块那一列仍然是板块的数 */
    var cols = [{ name: "行业", st: ind, ref: true }].concat(M.SEGMENTS.map(function (s) { return { name: s, seg: s, st: state.segment === s && !state.brand ? st : M.fullStats(model, { segment: s }) }; }));
    if (state.brand) cols.splice(1, 0, { name: model.brand[state.brand].name, st: st, brand: true });
    function val(x, kind, id) {
      if (kind === "group") { var g = x.groups[id]; return { cnt: g.official, den: x.coverage.vehicles, rate: any ? g.visible_rate : g.official_rate, offRate: g.official_rate }; }
      if (kind === "scene") { var s = x.scenes[M.SCENES.indexOf(id)]; return { cnt: s.official, den: x.coverage.vehicles, rate: any ? s.visible_rate : s.official_rate, offRate: s.official_rate, any: s.any }; }
      var f = x.forms[M.FORMS.indexOf(id)]; return { cnt: f.vehicles, den: x.coverage.official, rate: f.rate, offRate: f.rate };
    }
    var rows = [{ kind: "group", id: "deal", name: "即时成交（新购 ∪ 金融 ∪ 置换）" }, { kind: "group", id: "retain", name: "存量经营（再购 ∪ 推荐 ∪ 积分）" }]
      .concat(M.SCENES.map(function (id) { return { kind: "scene", id: id, name: model.sceneName[id] }; }))
      .concat(M.FORMS.map(function (id) { return { kind: "form", id: id, name: formName(id) }; }));
    var head = '<tr><th class="lbl">占多少款车</th>' + cols.map(function (c, i) {
      if (c.ref) return "<th>行业</th>";
      if (c.brand) return "<th>" + esc(c.name) + "</th>";
      var on = (c.seg === state.segment) || (state.brand && model.brand[state.brand].segment === c.seg);
      return '<th><button type="button" class="' + (on ? "on" : "") + '" data-seg="' + c.seg + '" style="color:' + SEG_COLOR[c.seg] + '" title="点一下：只看' + c.seg + '；再点恢复"><u style="background:' + SEG_COLOR[c.seg] + '"></u>' + c.seg + "</button></th>";
    }).join("") + "</tr>";
    var body = "", group = "";
    rows.forEach(function (r) {
      var isGrp = r.kind === "group", gName = isGrp ? "两组" : r.kind === "scene" ? "六类场景（分母：全部车型）" : "六种形态（分母：有官方公示的车型）";
      if (gName !== group) { group = gName; body += '<tr class="mx-grp"><td colspan="' + (cols.length + 1) + '">' + gName + "</td></tr>"; }
      var vals = cols.map(function (c) { return val(c.st, r.kind, r.id); }), max = Math.max.apply(null, vals.map(function (v) { return v.rate || 0; }));
      body += "<tr><td class=\"mx-l\">" + r.name + "</td>" + vals.map(function (v, i) {
        var c = cols[i], base = vals[0], isRef = !!c.ref && cols.length > 1 && !state.brand, rel = v.rate && base.rate ? v.rate / base.rate * 100 : null, empty = !v.rate;
        /* 底色深浅 = 这一行里的高低；底色深过四成时字换成白的 */
        var a = c.ref ? 0 : state.view === "index" ? (rel == null ? 0.04 : Math.max(0.04, Math.min(0.62, (rel - 30) / 220))) : (empty ? 0.04 : 0.07 + 0.6 * v.rate / (max || 1));
        var bg = c.ref ? "" : "background:rgba(49,91,149," + a.toFixed(3) + ")";
        var main = state.view === "index" ? ix(rel) : pct(v.rate), sub = state.view === "index" ? pct(v.rate) : n(v.cnt) + " / " + n(v.den);
        var hi = state.view === "index" && rel != null && rel >= 140 && !empty;
        return '<td><button type="button" class="mx-c' + (isRef ? " is-ref" : "") + (empty ? " is-none" : "") + (hi ? " is-hi" : "") + (a >= 0.4 ? " is-dark" : "") + '" style="' + bg + '" data-open="' + r.kind + ":" + r.id + '"' + (c.seg && c.seg !== state.segment ? ' data-ctx="' + c.seg + '"' : "") +
          tip({ name: c.name + " · " + r.name + (state.view === "index" ? " · 相对行业指数" : " · 覆盖率"), value: main, num: n(v.cnt) + " 款", den: n(v.den) + " 款", any: "覆盖率 " + pct(v.rate) + (rel != null ? " · 相对行业指数 " + ix(rel) : ""), basis: state.view === "index" ? BASIS_INDEX : (r.kind === "form" ? BASIS_FORM : BASIS_SCENE), date: DATE }) + ">" +
          "<b>" + main + "</b><small>" + sub + "</small></button></td>";
      }).join("") + "</tr>";
    });
    return '<section class="card col-7"><div class="card-h"><div><h2 class="card-t">四大板块策略矩阵</h2><p class="card-q">同一套指标下横向比：谁在哪一项上明显偏高或偏低。</p></div>' +
      '<div class="view-toggle"><button type="button" data-view="rate"' + (state.view === "rate" ? ' class="on"' : "") + ">覆盖率</button><button type=\"button\" data-view=\"index\"" + (state.view === "index" ? ' class="on"' : "") + ">相对行业指数</button></div></div>" +
      '<div class="mx-wrap"><table class="mx"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
      '<details class="method"><summary>怎么算的、能得出什么</summary><p><b>算法：</b>每格是' + (any ? "含门店挂牌的覆盖" : "官方覆盖") + "率（分子 ÷ 分母）；切到“相对行业指数”后，每格是板块覆盖率 ÷ 行业覆盖率 × 100。</p><p><b>能得出：</b>各板块的强项和短板，比如新能源强在配置和服务、豪华强在金融和老客户机制。</p><p><b>不能得出：</b>竞争力高低。指数只说明是行业平均的多少倍；板块里某一项可能由一家品牌主导，要点进去看品牌贡献。</p></details></section>";
  }

  /* 品牌案例：每个板块里，平均每款车官方覆盖的场景数和形态数加起来最多的品牌（至少 I.MIN_CASE 款车有官方公示） */
  function casesHtml() {
    var all = M.brandStats(model, {}), cards = "";
    M.SEGMENTS.forEach(function (seg) {
      var st = M.fullStats(model, { segment: seg }), c = all.filter(function (b) { return b.segment === seg && b.coverage.official >= I.MIN_CASE; });
      if (!c.length) { cards += '<div class="case"><div class="case-top"><span class="case-seg" style="color:' + SEG_COLOR[seg] + '">' + seg + '</span></div><h3>暂无</h3><p class="case-why">这个板块里还没有至少 ' + I.MIN_CASE + ' 款车有官方公示的品牌。</p></div>'; return; }
      c.sort(function (a, b) { return (b.richness.form_mean + b.richness.scene_mean) - (a.richness.form_mean + a.richness.scene_mean); });
      var b = c[0], diff = [];
      b.scenes.forEach(function (s, i) { if (s.official >= 2) diff.push({ name: s.name, d: s.official_rate - st.scenes[i].official_rate, me: s.official_rate, seg: st.scenes[i].official_rate }); });
      b.forms.forEach(function (f, i) { if (f.vehicles >= 2) diff.push({ name: f.name, d: f.rate - st.forms[i].rate, me: f.rate, seg: st.forms[i].rate }); });
      diff.sort(function (x, y) { return y.d - x.d; });
      var covered = b.scenes.filter(function (s) { return s.official > 0; }).length;
      var pols = topPolicies(function (p) { return p.brand_id === b.brand_id; }).slice(0, 2);
      cards += '<div class="case"><div class="case-top"><span class="case-seg" style="color:' + SEG_COLOR[seg] + '">' + seg + '</span><span>' + (b.sales_rank ? "10 月销量第 " + b.sales_rank + " 名" : "10 月销量未采集") + "</span></div>" +
        "<h3>" + esc(b.name) + '</h3><p class="case-why">入选理由：' + seg + "里官方覆盖的场景数和形态数加起来最多；" + covered + " 类场景都有官方公示" +
        (diff.length ? "；" + diff.slice(0, 2).map(function (x) { return x.name + " 覆盖 " + pct(x.me) + "（板块 " + pct(x.seg) + "）"; }).join("，") : "") + "。</p>" +
        '<ul class="case-kv"><li><span>在售车型</span><b>' + b.coverage.vehicles + ' 款</b></li><li><span>有官方公示</span><b>' + b.coverage.official + ' 款</b></li>' +
        '<li><span>平均每款车</span><b>' + (Math.round(b.richness.scene_mean * 100) / 100) + " 个场景 · " + (Math.round(b.richness.form_mean * 100) / 100) + ' 种形态</b></li></ul><ol class="case-pol">' +
        pols.map(function (p) { return '<li><button type="button" class="link" data-open="policy:' + p.id + '" style="text-align:left"><span class="pol-t">' + esc(p.title) + '</span>' + esc(cut(p.content, 44)) + '</button><div class="pol-n">' + linked(p) + " 款车 · " + formName(p.form) + "</div></li>"; }).join("") +
        '</ol><div class="case-foot"><button type="button" class="btn btn-sm" data-open="brand:' + b.brand_id + '">看品牌</button><a class="btn btn-sm" href="../#/brand/' + b.brand_id + '" target="_blank" rel="noopener">政策速览表</a></div></div>';
    });
    return '<section class="card col-12"><div class="card-h"><div><h2 class="card-t">值得研究的品牌案例</h2><p class="card-q">每个板块一个：至少 ' + I.MIN_CASE + ' 款车有官方公示的品牌里，平均每款车“官方覆盖的场景数 + 形态数”最多的；完整的品牌画像在第三阶段。</p></div></div><div class="cases">' + cards + "</div></section>";
  }
  function notesHtml() {
    return '<section class="notes"><details class="method"><summary>数据来源及统计口径</summary><ul>' +
      "<li><b>数据日期：</b>" + DATE + " 截面，69 个品牌、854 款在售车型；下一个截面进来后才有趋势。</li>" +
      "<li><b>来源：</b>官方 = 官网原文、官网接口、官方海报（文字识别）、官方 App 说明；门店挂牌 = 汽车之家上经销商或直营门店自己发布的报价（北京等地部分门店，是抽样）。</li>" +
      "<li><b>口径：</b>车型按 ID 去重；车型状态三种互斥（有官方公示 / 只有门店挂牌 / 没查到）。场景覆盖率的分母是全部车型，形态覆盖率的分母是有官方公示的车型。</li>" +
      "<li><b>板块：</b>按品牌归属划分，新能源含传统集团下面的新能源子品牌，领克、坦克这类油电都卖的算自主。</li>" +
      "<li><b>不能得出的：</b>全国真实成交折扣、各品牌实际优惠金额排名、金融综合成本、政策对销量的因果贡献、复购率、推荐转化率、积分核销率。</li>" +
      '<li>完整的数据字典、指标定义、质量报告、核验基准见 <a href="' + DOCS + '" target="_blank" rel="noopener">项目文档</a>；逐条政策的原文和出处见 <a href="' + SITE + '" target="_blank" rel="noopener">政策速览表</a>。</li></ul></details></section>';
  }

  /* ---------- 政策列表 ---------- */
  function topPolicies(f) {
    return db.policies.filter(function (p) { return p.status === "active" && p.source_level === "官方" && f(p); })
      .sort(function (a, b) { return linked(b) - linked(a); });
  }
  function polHtml(p) {
    var k = linked(p);
    return '<div class="d-pol"><div class="d-pol-t">' + esc(p.title) + '</div><p class="d-pol-x">' + esc(cut(p.content, 110)) + "</p><div class=\"d-pol-m\">" + esc(model.brand[p.brand_id].name) + " · " + model.sceneName[p.scene] + " · " + formName(p.form) + " · " + k + " 款车" +
      (p.validity_text ? " · " + esc(cut(p.validity_text, 30)) : "") + '</div><button type="button" class="link" data-open="policy:' + p.id + '">看详情和原文出处</button></div>';
  }
  function brandListHtml(items, unit, type) {       /* items: [{ id, name, vehicles, brand_vehicles }] */
    if (!items.length) return '<div class="d-empty">没有。</div>';
    return '<ul class="d-list">' + items.map(function (b) {
      var w = b.brand_vehicles ? b.vehicles / b.brand_vehicles : 0;
      return '<li><button type="button" class="d-item" data-open="brand:' + b.id + '"><span class="d-n">' + esc(b.name) + "</span><span class=\"d-v\">" + b.vehicles + "<small>" + unit + (b.brand_vehicles ? " / " + b.brand_vehicles + " 款" : "") + "</small></span>" +
        '<span class="d-mini"><i class="b-off" style="width:' + (w * 100).toFixed(1) + '%"></i></span></button></li>';
    }).join("") + "</ul>";
  }

  /* ---------- 抽屉 ---------- */
  function openDrawer(type, id, ctx) {
    drawerCur = { type: type, id: id, ctx: ctx };
    var html = "", title = "", sub = "";
    var st = M.fullStats(model, ctx && !state.brand ? { segment: ctx } : flt()), ind = M.fullStats(model, {});
    var scopeName = ctx && !state.brand ? ctx : scopeLabel();
    function kpis(list) { return '<div class="d-kpis">' + list.map(function (k) { return '<div class="d-kpi"><small>' + k[0] + "</small><b>" + k[1] + "</b></div>"; }).join("") + "</div>"; }
    function itemOf(x, kind, key) {
      if (kind === "scene") return x.scenes[M.SCENES.indexOf(key)];
      return x.forms[M.FORMS.indexOf(key)];
    }
    if (type === "scene" || type === "form") {
      var isScene = type === "scene", name = isScene ? model.sceneName[id] : formName(id), def = isScene ? SCENE_DEF[id] : FORM_DEF[id];
      var cur = itemOf(st, type, id), base = itemOf(ind, type, id), rel = isScene ? cur.official_rate / base.official_rate : cur.rate / base.rate;
      var contrib = M.contribution(model, { segment: ctx && !state.brand ? ctx : state.segment, dimension: isScene ? "scene" : "form", key: id });
      title = name; sub = scopeName + " · " + (isScene ? "场景" : "形态");
      html += '<p class="card-sub">' + def + "</p>" + kpis(isScene
        ? [["官方覆盖率", pct(cur.official_rate)], ["含门店挂牌", pct(cur.visible_rate)], ["相对行业指数", ix(rel * 100)]]
        : [["形态覆盖率", pct(cur.rate)], ["涉及品牌", cur.brands + " 个"], ["相对行业指数", ix(rel * 100)]]) +
        '<div class="d-note">' + (isScene ? BASIS_SCENE : BASIS_FORM) + "。行业：" + pct(isScene ? base.official_rate : base.rate) + "（" + (isScene ? base.official : base.vehicles) + " 款）。</div>";
      html += '<div class="d-h">四个板块<span>覆盖率 · 相对行业指数</span></div><table class="d-table"><tr><th>板块</th><th>官方覆盖</th><th>含门店</th><th>指数</th></tr>' +
        [{ name: "行业", st: ind }].concat(M.SEGMENTS.map(function (s) { return { name: s, st: M.fullStats(model, { segment: s }) }; })).map(function (x) {
          var v = itemOf(x.st, type, id), r = isScene ? v.official_rate : v.rate;
          return '<tr><td class="nm">' + x.name + "</td><td>" + pct(r) + "<small> " + (isScene ? v.official : v.vehicles) + " 款</small></td><td>" + (isScene ? pct(v.visible_rate) : "—") + "</td><td>" + ix(r / (isScene ? base.official_rate : base.rate) * 100) + "</td></tr>";
        }).join("") + "</table>";
      html += '<div class="d-h">哪些品牌在给<span>覆盖车型数 / 该品牌在售车型数</span></div>' + brandListHtml(contrib.list.slice(0, 12), "款") + (contrib.top_share >= 0.5 ? '<div class="d-note warn">' + esc(contrib.top.name) + " 一家占 " + pct(contrib.top_share) + "，不能当成" + scopeName + "的普遍做法。</div>" : "");
      var pols = topPolicies(function (p) { return (isScene ? p.scene === id : p.form === id) && (!state.brand || p.brand_id === state.brand) && (!ctx || state.brand || segOfPolicy(p) === ctx); }).slice(0, 8);
      html += '<div class="d-h">代表政策<span>按适用车型数排，点开看原文和出处</span></div>' + (pols.length ? pols.map(polHtml).join("") : '<div class="d-empty">这个范围里没有官方公示的' + name + "。</div>");
    } else if (type === "group") {
      var g = st.groups[id], gi = ind.groups[id], nm = id === "deal" ? "即时成交及客户转化" : "存量客户经营", which = id === "deal" ? M.DEAL : M.RETAIN;
      title = nm; sub = scopeName;
      html += '<p class="card-sub">' + (id === "deal" ? "新购权益、金融方案、置换补贴至少有一样。" : "再购权益、好友推荐、会员积分至少有一样。") + "按车型去重后的并集。</p>" +
        kpis([["官方覆盖率", pct(g.official_rate)], ["含门店挂牌", pct(g.visible_rate)], ["涉及品牌", g.brands + " 个"]]) +
        '<div class="d-h">四个板块</div><table class="d-table"><tr><th>板块</th><th>官方覆盖</th><th>含门店</th><th>相对行业</th></tr>' +
        [{ name: "行业", st: ind }].concat(M.SEGMENTS.map(function (s) { return { name: s, st: M.fullStats(model, { segment: s }) }; })).map(function (x) {
          var v = x.st.groups[id];
          return "<tr><td class=\"nm\">" + x.name + "</td><td>" + pct(v.official_rate) + "<small> " + v.official + " 款</small></td><td>" + pct(v.visible_rate) + "</td><td>" + ix(v.official_rate / gi.official_rate * 100) + "</td></tr>";
        }).join("") + "</table>";
      html += '<div class="d-h">组里的场景</div><ul class="d-list">' + st.scenes.filter(function (s) { return which.indexOf(s.id) >= 0; }).map(function (s) {
        return '<li><button type="button" class="d-item" data-open="scene:' + s.id + '"><span class="d-n">' + s.name + '</span><span class="d-v">' + pct(s.official_rate) + "<small>" + s.official + " / " + st.coverage.vehicles + " 款</small></span></button></li>";
      }).join("") + "</ul>";
    } else if (type === "coverage") {
      var c = st.coverage;
      title = "车型的政策来源"; sub = scopeName;
      html += kpis([["有官方公示", n(c.official) + " 款"], ["只有门店挂牌", n(c.dealer_only) + " 款"], ["没查到", n(c.none_total) + " 款"]]) +
        '<div class="d-h">四个板块</div><table class="d-table"><tr><th>板块</th><th>有官方公示</th><th>只有门店挂牌</th><th>没查到</th></tr>' +
        [{ name: "行业", st: ind }].concat(M.SEGMENTS.map(function (s) { return { name: s, st: M.fullStats(model, { segment: s }) }; })).map(function (x) {
          var v = x.st.coverage;
          return "<tr><td class=\"nm\">" + x.name + "</td><td>" + pct(v.official_rate) + "<small> " + v.official + " 款</small></td><td>" + pct(v.dealer_only_rate) + "<small> " + v.dealer_only + " 款</small></td><td>" + pct(v.none_rate) + "<small> " + v.none_total + " 款</small></td></tr>";
        }).join("") + "</table>" +
        '<div class="d-note">三种状态互斥，合计等于全部车型。“没查到”不等于“品牌没给”；只有媒体报道、没有官方或门店出处的也算没查到。</div>';
    } else if (type === "source") {
      var e = (I.build(M, model, flt(), today()).insights.filter(function (o) { return o.rule === "E"; })[0]);
      title = "官方公示和门店挂牌"; sub = scopeLabel();
      html += (e ? "<p>" + esc(e.fact) + "</p><p class=\"cmp\">" + esc(e.benchmark) + "</p>" : "") + kpis([["有官方公示", pct(st.coverage.official_rate)], ["只有门店挂牌", pct(st.coverage.dealer_only_rate)], ["门店挂牌里是现金让利", n(st.coverage.dealer_cash) + " 款"]]) +
        '<div class="d-h">四个板块<span>款数 · 占该板块在售车型</span></div><table class="d-table"><tr><th>板块</th><th>有官方公示</th><th>只有门店挂牌</th><th>没查到</th></tr>' +
        [{ name: "行业", st: ind }].concat(M.SEGMENTS.map(function (s) { return { name: s, st: M.fullStats(model, { segment: s }) }; })).map(function (x) {
          var v = x.st.coverage;
          return "<tr><td class=\"nm\">" + x.name + "</td><td>" + v.official + "<small> " + pct(v.official_rate) + "</small></td><td>" + v.dealer_only + "<small> " + pct(v.dealer_only_rate) + "</small></td><td>" + v.none_total + "<small> " + pct(v.none_rate) + "</small></td></tr>";
        }).join("") + "</table>" +
        '<div class="d-h">只在门店挂牌的车型最多的品牌<span>款数 · 占该品牌在售车型</span></div><ul class="d-list">' + dealerBrands(8).map(dealerBrandItem).join("") + "</ul>" +
        '<div class="d-note">门店挂牌只取了北京等地部分门店的报价，是抽样，不是全国行情，也不代表实际成交价。要看具体挂牌内容，到政策速览表里按品牌查看。</div>' +
        '<div class="case-foot"><a class="btn btn-sm" href="' + SITE + '" target="_blank" rel="noopener">去政策速览表</a></div>';
    } else if (type === "expiry") {
      var soon = db.policies.filter(function (p) { return p.status === "active" && p.end_date && p.end_date >= today() && p.end_date <= plusDays(today(), 30); });
      title = "30 天内到期的现行政策"; sub = "按 " + today() + " 算";
      html += '<p class="card-sub">到期后是续、是改还是停，要等下一次采集才知道。</p>' + kpis([["30 天内到期", n(soon.length) + " 条"], ["现行政策", n(db.policies.filter(function (p) { return p.status === "active"; }).length) + " 条"], ["没写有效期", n(db.policies.filter(function (p) { return p.status === "active" && !p.validity_text; }).length) + " 条"]]) +
        '<div class="d-h">到期日分布</div><ul class="d-list">' + dates(soon).map(function (d) { return '<li class="d-item static"><span class="d-n">' + d[0] + '</span><span class="d-v">' + d[1] + "<small>条</small></span></li>"; }).join("") + "</ul>" +
        '<div class="d-h">先到期的几条<span>点开看原文</span></div>' + soon.slice().sort(function (a, b) { return a.end_date < b.end_date ? -1 : 1; }).slice(0, 10).map(polHtml).join("");
    } else if (type === "brand") {
      var b = model.brand[id], bs = M.fullStats(model, { brand: id }), bc = bs.coverage, segSt = M.fullStats(model, { segment: b.segment });
      title = b.name; sub = (b.faction && b.faction !== b.segment ? b.segment + " · " + b.faction : b.segment) + (b.monthly_sales ? " · 10 月销量 " + n(b.monthly_sales) + " 辆（第 " + b.sales_rank + " 名）" : " · 10 月销量未采集") + " · " + b.source_status;
      html += kpis([["在售车型", bc.vehicles + " 款"], ["有官方公示", bc.official + " 款"], ["只有门店挂牌", bc.dealer_only + " 款"]]) +
        '<div class="d-h">六类场景和六种形态<span>官方覆盖率 · 板块平均 · 相对行业</span></div><table class="d-table"><tr><th>项目</th><th>本品牌</th><th>板块</th><th>指数</th></tr>' +
        bs.scenes.map(function (s, i) { var base = ind.scenes[i]; return "<tr><td class=\"nm\">" + s.name + "</td><td>" + pct(s.official_rate) + "<small> " + s.official + " 款</small></td><td>" + pct(segSt.scenes[i].official_rate) + "</td><td>" + ix(base.official_rate ? s.official_rate / base.official_rate * 100 : null) + "</td></tr>"; }).join("") +
        bs.forms.map(function (f, i) { var base = ind.forms[i]; return "<tr><td class=\"nm\">" + f.name + "</td><td>" + pct(f.rate) + "<small> " + f.vehicles + " 款</small></td><td>" + pct(segSt.forms[i].rate) + "</td><td>" + ix(base.rate ? f.rate / base.rate * 100 : null) + "</td></tr>"; }).join("") + "</table>" +
        '<div class="d-note">平均每款有官方公示的车覆盖 ' + (Math.round(bs.richness.scene_mean * 100) / 100) + " 个场景、" + (Math.round(bs.richness.form_mean * 100) / 100) + " 种形态。覆盖率只说明公开公示的比例，不说明力度；策略标签和完整画像在第三阶段。</div>";
      var bp = topPolicies(function (p) { return p.brand_id === id; }).slice(0, 6);
      html += '<div class="d-h">代表政策<span>按适用车型数排</span></div>' + (bp.length ? bp.map(polHtml).join("") : '<div class="d-empty">这个品牌没有查到官方原文，只有门店挂牌或媒体报道。</div>');
      html += '<div class="d-h">全部车型<span>点车名到政策速览表看逐条政策</span></div><div class="d-veh">' + (model.vehOfBrand[id] || []).map(function (vid) {
        var v = model.veh[vid], f = model.flags[vid];
        return '<a href="../#/model/' + encodeURIComponent(vid) + '" target="_blank" rel="noopener" class="' + (f.status === "none" ? "is-none" : f.status === "dealer" ? "is-dl" : "") + '" title="' + (v.price_text ? "指导价 " + esc(v.price_text) : "") + '">' + esc(v.name) + "</a>";
      }).join("") + "</div>" + '<div class="case-foot"><a class="btn btn-sm" href="../#/brand/' + encodeURIComponent(id) + '" target="_blank" rel="noopener">在政策速览表里看这个品牌</a></div>';
    } else if (type === "policy") {
      var p = model.pol[id];
      if (!p) { title = "找不到这条政策"; }
      else {
        var srcs = (p.sources || []).map(function (sid) { return model.db.sources.filter(function (s) { return s.id === sid; })[0]; }).filter(Boolean);
        title = p.title; sub = model.brand[p.brand_id].name + " · " + model.sceneName[p.scene] + (formName(p.form) !== model.sceneName[p.scene] ? " · " + formName(p.form) : "");
        html += "<p style=\"margin:0 0 8px\">" + esc(p.content) + "</p>" + kpis([["来源等级", p.source_level === "官方" ? "官方" : p.source_level === "门店挂牌" ? "门店挂牌" : "其他"], ["适用车型", linked(p) + " 款"], ["适用范围", p.applicability_scope]]) +
          '<div class="d-h">有效期</div><div>' + (p.validity_text ? esc(p.validity_text) + (p.end_date ? "（结束日 " + p.end_date + "）" : "") : "没有写有效期") + "</div>" +
          '<div class="d-h">原文出处<span>' + esc(p.source_type || "") + "</span></div><ul class=\"d-src\">" + srcs.map(function (s) {
            return "<li>" + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label || s.url) + "</a>" : esc(s.label || s.id)) + (s.at ? '<span class="card-sub"> · ' + s.at + " 采集</span>" : "") + "</li>";
          }).join("") + "</ul>" +
          '<div class="d-h">适用车型</div><div class="d-veh">' + (model.polVeh[p.id] || []).map(function (vid) {
            var v = model.veh[vid];
            return '<a href="../#/model/' + encodeURIComponent(vid) + '" target="_blank" rel="noopener">' + esc(v.name) + "</a>";
          }).join("") + "</div>" +
          (p.source_level !== "官方" ? '<div class="d-note warn">这条不是官方原文（' + p.source_level + "），只代表" + (p.source_level === "门店挂牌" ? "发布它的那家门店" : "媒体报道") + "，不能当成厂家政策。</div>" : "");
      }
    }
    drawerTitle.innerHTML = esc(title) + (sub ? "<small>" + esc(sub) + "</small>" : "");
    drawerBody.innerHTML = html;
    drawerBox.hidden = false; $("#drawer-mask").hidden = false;
    drawerBody.scrollTop = 0;
  }
  function dates(list) {
    var o = {};
    list.forEach(function (p) { o[p.end_date] = (o[p.end_date] || 0) + 1; });
    return Object.keys(o).sort().map(function (d) { return [d, o[d]]; });
  }
  function closeDrawer() { drawerBox.hidden = true; $("#drawer-mask").hidden = true; drawerCur = null; }
  function toggleNav() { var open = $("#sidenav").classList.toggle("is-open"); $("#nav-mask").hidden = !open; }
  function closeNav() { $("#sidenav").classList.remove("is-open"); $("#nav-mask").hidden = true; }

  /* ---------- 提示 ---------- */
  function renderTip(o, x, y) {
    var rows = [["数值", o.value || ""]];
    if (o.num) rows.push(["分子", o.num]);
    if (o.den) rows.push(["分母", o.den]);
    if (o.any) rows.push(["另外", o.any]);
    if (o.detail) rows.push(["", o.detail]);
    tt.innerHTML = "<b>" + esc(o.name || "") + "</b><table>" + rows.map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>"; }).join("") + "</table>" +
      (o.basis ? '<span class="basis">' + esc(o.basis) + "</span>" : "") + '<span class="basis">数据日期 ' + esc(o.date || DATE) + "</span>";
    tt.hidden = false;
    var w = tt.offsetWidth, h = tt.offsetHeight, left = x + 14, top = y + 16;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    tt.style.left = Math.max(8, left) + "px"; tt.style.top = Math.max(8, top) + "px";
  }

  /* ---------- 导出 ---------- */
  function q(s) { return '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"'; }
  function line(arr) { return arr.map(q).join(","); }
  function buildCsv(st) {
    var c = st.coverage, any = state.src === "any", L = [];
    var scope = state.brand ? model.brand[state.brand].name : state.segment || "整体";
    L.push(line(["中国汽车行业商务政策情报平台 · 行业总览"]));
    L.push(line(["数据日期", DATE]));
    L.push(line(["筛选范围", scope]));
    L.push(line(["场景与两组的口径", any ? "含门店挂牌" : "只看官方公示"]));
    L.push(line(["口径", "车型按 ID 去重。车型状态三种互斥：有官方公示 / 只有门店挂牌 / 没查到，合计等于全部车型。场景覆盖率的分母是范围内全部车型；形态覆盖率的分母是有官方公示的车型，形态可以重叠。官方 = A 级来源；门店挂牌 = 汽车之家上经销商或直营门店的报价，是抽样。来源：官网原文、官网接口、官方海报、官方 App 说明、汽车之家经销商报价。"]));
    L.push("");
    L.push(line(["一、关键指标"]));
    L.push(line(["指标", "数值", "百分比", "分子", "分母", "口径"]));
    L.push(line(["在售车型", c.vehicles + " 款", "", c.vehicles, "", c.brands + " 个品牌"]));
    L.push(line(["有官方公示的车型", c.official, pct(c.official_rate), c.official, c.vehicles, "有官方来源现行政策的车型数 ÷ 全部车型数"]));
    L.push(line(["只有门店挂牌的车型", c.dealer_only, pct(c.dealer_only_rate), c.dealer_only, c.vehicles, "没有官方政策、但有门店挂牌的车型数 ÷ 全部车型数"]));
    L.push(line(["没查到政策的车型", c.none_total, pct(c.none_rate), c.none_total, c.vehicles, "什么都没有或只有媒体报道的车型数 ÷ 全部车型数"]));
    L.push(line(["综合政策可见率", c.visible, pct(c.visible_rate), c.visible, c.vehicles, "有官方政策或门店挂牌政策的车型数 ÷ 全部车型数"]));
    L.push(line(["即时成交覆盖率" + (any ? "（含门店挂牌）" : ""), any ? st.groups.deal.any : st.groups.deal.official, pct(any ? st.groups.deal.visible_rate : st.groups.deal.official_rate), any ? st.groups.deal.any : st.groups.deal.official, c.vehicles, "新购权益、金融方案、置换补贴至少一样"]));
    L.push(line(["存量经营覆盖率" + (any ? "（含门店挂牌）" : ""), any ? st.groups.retain.any : st.groups.retain.official, pct(any ? st.groups.retain.visible_rate : st.groups.retain.official_rate), any ? st.groups.retain.any : st.groups.retain.official, c.vehicles, "再购权益、好友推荐、会员积分至少一样"]));
    L.push("");
    L.push(line(["二、六类场景"]));
    L.push(line(["场景", "分析组", "官方覆盖车型数", "含门店覆盖车型数", "范围内车型数", "官方覆盖率", "综合可见覆盖率", "涉及品牌数", "范围内品牌数", "品牌普及率"]));
    st.scenes.forEach(function (s) { L.push(line([s.name, s.group === "deal" ? "即时成交及客户转化" : "存量客户经营", s.official, s.any, c.vehicles, pct(s.official_rate), pct(s.visible_rate), s.brands, c.brands, pct(s.brand_penetration)])); });
    L.push("");
    L.push(line(["三、六种权益形态"]));
    L.push(line(["形态", "给了的车型数", "有官方公示的车型数", "形态覆盖率", "涉及品牌数", "范围内品牌数", "品牌普及率"]));
    st.forms.forEach(function (f) { L.push(line([f.name, f.vehicles, c.official, pct(f.rate), f.brands, c.brands, pct(f.brand_penetration)])); });
    L.push("");
    L.push(line(["四、板块矩阵（" + (any ? "含门店挂牌" : "官方") + "覆盖率）"]));
    /* 板块那一列始终是板块的数；选了品牌时再单独加一列品牌 */
    var cols = [{ name: "行业", st: M.fullStats(model, {}) }].concat(M.SEGMENTS.map(function (s) { return { name: s, st: s === state.segment && !state.brand ? st : M.fullStats(model, { segment: s }) }; }));
    if (state.brand) cols.push({ name: model.brand[state.brand].name, st: st });
    L.push(line(["类别", "项目"].concat(cols.map(function (x) { return x.name + " 覆盖率"; })).concat(cols.map(function (x) { return x.name + " 分子/分母"; }))));
    [["group", "deal", "两组", "即时成交"], ["group", "retain", "两组", "存量经营"]].concat(M.SCENES.map(function (id) { return ["scene", id, "场景", model.sceneName[id]]; })).concat(M.FORMS.map(function (id) { return ["form", id, "形态", formName(id)]; })).forEach(function (r) {
      var vals = cols.map(function (x) {
        var v = r[0] === "group" ? x.st.groups[r[1]] : r[0] === "scene" ? x.st.scenes[M.SCENES.indexOf(r[1])] : x.st.forms[M.FORMS.indexOf(r[1])];
        var den = r[0] === "form" ? x.st.coverage.official : x.st.coverage.vehicles, cnt = r[0] === "group" ? (any ? v.any : v.official) : (r[0] === "scene" ? (any ? v.any : v.official) : v.vehicles);
        return { cnt: cnt, den: den, rate: r[0] === "form" ? v.rate : (any ? v.visible_rate : (r[0] === "group" ? v.official_rate : v.official_rate)) };
      });
      L.push(line([r[2], r[3]].concat(vals.map(function (v) { return pct(v.rate); })).concat(vals.map(function (v) { return v.cnt + " / " + v.den; }))));
    });
    L.push("");
    L.push(line(["说明", "覆盖率只说明公开公示的比例，不说明力度大小；没查到不代表品牌没给。门店挂牌是抽样，不代表全国。"]));
    return L.join("\r\n");
  }
  function exportCsv() {
    var text = "\uFEFF" + buildCsv(lastStats), blob = new Blob([text], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = "行业总览_" + DATE + "_" + (state.brand ? model.brand[state.brand].name : state.segment || "整体") + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast("已导出 " + (state.brand ? model.brand[state.brand].name : state.segment || "整体") + " 的数据（CSV，带数据日期和口径）");
  }

  /* ---------- 总渲染 ---------- */
  function render() {
    if (!model) return;
    lastStats = M.fullStats(model, flt());
    $("#top-date").textContent = "数据日期 " + DATE;
    $("#crumbs").innerHTML = '<span>行业洞察</span><span class="sep">/</span><b>行业总览</b>' + (state.brand || state.segment ? '<span class="sep">/</span><b>' + esc(scopeLabel()) + "</b>" : "");
    main.innerHTML = headHtml(lastStats) + filtersHtml() + kpiHtml(lastStats) + '<div class="grid">' + insightsHtml() + barsHtml(lastStats) + formsHtml(lastStats) + sourceHtml() + matrixHtml(lastStats) + casesHtml() + "</div>" + notesHtml();
  }

  /* ---------- 事件 ---------- */
  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target, el;
      if (t.id === "nav-toggle") { toggleNav(); return; }
      if (t.id === "nav-mask") { closeNav(); return; }
      /* 导航里点什么都会收起导航（手机上导航盖在内容上面）；还没做的页面说明一句 */
      if ((el = t.closest ? t.closest("#sidenav") : null)) {
        closeNav();
        var todo = t.closest("[data-todo]");
        if (todo) toast("“" + todo.firstChild.textContent + "”要到第" + STAGE[todo.getAttribute("data-todo")].slice(-1) + "阶段才做，现在只有行业总览。");
        return;
      }
      if (t.id === "drawer-mask" || t.id === "drawer-close") { closeDrawer(); return; }
      if ((el = t.closest ? t.closest("[data-nav-go]") : null)) { closeNav(); return; }
      if ((el = t.closest ? t.closest("[data-open]") : null)) {
        var p = el.getAttribute("data-open").split(":");
        e.preventDefault();
        openDrawer(p[0], p[1] || null, el.getAttribute("data-ctx") || null);
        return;
      }
      if ((el = t.closest ? t.closest("[data-seg]") : null)) {
        var seg = el.getAttribute("data-seg");
        state.segment = seg && state.segment !== seg ? seg : null; state.brand = null; writeHash(); return;
      }
      if ((el = t.closest ? t.closest("[data-src]") : null)) { state.src = el.getAttribute("data-src"); writeHash(); return; }
      if ((el = t.closest ? t.closest("[data-view]") : null)) { state.view = el.getAttribute("data-view"); writeHash(); return; }
      if (t.closest("[data-clear]")) { state.segment = null; state.brand = null; writeHash(); return; }
      if (t.closest("[data-export]")) { exportCsv(); return; }
    });
    document.addEventListener("change", function (e) {
      if (e.target.id === "f-seg") { state.segment = e.target.value || null; state.brand = null; writeHash(); }
      if (e.target.id === "f-brand") { state.brand = e.target.value || null; if (state.brand) state.segment = model.brand[state.brand].segment; writeHash(); }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeDrawer(); closeNav(); } });
    document.addEventListener("mousemove", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-tt]") : null;
      if (!el) { if (!tt.hidden) tt.hidden = true; return; }
      var o; try { o = JSON.parse(el.getAttribute("data-tt")); } catch (x) { return; }
      renderTip(o, e.clientX, e.clientY);
    });
    document.addEventListener("scroll", function () { if (!tt.hidden) tt.hidden = true; }, true);
    window.addEventListener("hashchange", function () { readHash(); render(); });
    window.addEventListener("resize", closeNav);
  }

  function boot() {
    main = $("#main"); tt = $("#tt"); drawerBox = $("#drawer"); drawerBody = $("#drawer-body"); drawerTitle = $("#drawer-title");
    bind();
    fetch("data/site.json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (d) {
      db = d; model = M.prepare(db); DATE = model.snapshot_date;
      renderNav(); readHash(); render();
      window.__bi = { model: model, state: state, csv: function () { return buildCsv(lastStats); }, stats: function () { return lastStats; } };
    }).catch(function (err) {
      main.innerHTML = '<div class="error">数据没有读到（' + esc(err.message || err) + "）。这个页面要通过网站地址打开，不能直接双击文件。</div>";
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}());

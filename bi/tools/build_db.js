/* BI 数据库构建：把网站的数据文件整理成 BI 用的几张表（品牌、车型、政策、政策—车型关联、出处、快照），写到 bi/data/db.json。
 * “一条政策挂到哪几款车上、什么级别、属于哪种形态”的算法抄自网站 main.js，和网页、Excel 基准（bi/baseline）保持同一口径。
 * 只读网站的数据文件，不改任何东西。用法：node bi/tools/build_db.js */
"use strict";
var fs = require("fs");
var crypto = require("crypto");
var amounts = require("./amounts.js");
var OUT = __dirname.replace(/\\/g, "/") + "/../data/";      /* bi/data/：在哪个目录检出都能跑 */
var SITE = OUT + "../../";                                   /* 网站根目录 */
global.window = global;
require("../../policy-data.js");
require("../../lineups.js");
require("../../brands.js");
var D = window.POLICY_DATA;

/* ---------- 以下函数抄自 main.js（网站没有人工填写时走的分支） ---------- */
var TYPE_ORDER = ["new", "repurchase", "referral", "finance", "tradein", "points"];
var TYPE_NAME = D.types;
function brand(id) { for (var i = 0; i < D.brands.length; i++) if (D.brands[i].id === id) return D.brands[i]; return null; }
function modelsOf(bid) { return D.models.filter(function (m) { return m.brand === bid; }); }
function displayName(m) { return m.lineupName || m.name; }
function clone(p) { var q = {}; Object.keys(p).forEach(function (k) { q[k] = p[k]; }); return q; }
function appliesTo(p, m) {
  var a = p.applies;
  if (!a) return true;
  var toks = [m.id];
  if (m.imported) toks.push("imported");
  if (a.only && !a.only.some(function (t) { return toks.indexOf(t) >= 0; })) return false;
  if (a.exclude && a.exclude.some(function (t) { return toks.indexOf(t) >= 0; })) return false;
  return true;
}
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
function basePolicies(m) { return m.policies.map(function (p) { return withValidity(m, clone(p)); }).concat(bundlePolicies(m), brandPoliciesOf(m)); }
function gradeOf(m) {
  var pols = basePolicies(m);
  var act = pols.filter(function (p) { return p.status === "active"; }), a = false, b = false, media = false;
  if (!pols.length && m.pending) return "pending";
  if (!act.length) return pols.some(function (p) { return p.status === "todo"; }) ? "todo" : "none";
  act.forEach(function (p) {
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
var NEV_BRANDS = "leapmotor xiaomi xpeng li nio tesla ledao firefly aito shangjie luxeed stelato byd fcb denza galaxy zeekr smart ora wey fulwin icar avatr qiyuan deepal imm huajing aion voyah ep arcfox".split(" ");
var SEG_ORDER = [["nev", "新能源"], ["jv", "合资"], ["premium", "豪华"], ["own", "自主"]];
var SEG_NAME = { nev: "新能源", jv: "合资", premium: "豪华", own: "自主" };
function segOf(b) { return b.camp === "jv" ? "jv" : b.camp === "premium" ? "premium" : NEV_BRANDS.indexOf(b.id) >= 0 ? "nev" : "own"; }
var FORMS = [["cash", "现金折扣"], ["tradein", "置换补贴"], ["finance", "金融让利"], ["equip", "配置赠送"], ["service", "用车服务"], ["points", "积分"], ["other", "其他"]];
var FORM_NAME = {};
FORMS.forEach(function (f) { FORM_NAME[f[0]] = f[1]; });
var RE_FIN = /0\s*息|免息|低息|贴息|利率|年化|费率|首付|月供|月付|贷款|金融|融资租赁|利息|先享融|轻松贷|分期|期数/;
var RE_PRICE = /专享价|一口价|权益价|入手价|售价|上市价|指导价|标价|抢定价|尊享价|先享价|限时价|定价/;
var RE_SVC_TITLE = /ADS|NOA|辅助驾驶|领航|质保|保修|保养|流量|充电|补能|无忧|延保|救援|车联网|车机/;
var RE_CASH_TITLE = /挂牌|现金|保险补贴|保险现金|保险支持|尾款|立减|直减|直降|降价|红包|购置税|购车补贴|油转电|购车基金/;
var RE_EQP_TITLE = /选装|选配|套件|装备|外观|外饰|内饰|车色|车漆|车身|双色|轮毂|轮圈|座椅|套装|精品|礼包|附件|格栅|尾翼|踏板|车模|屏|音响|焕装|焕彩|膜类/;
var RE_TIN = /置换|换购|以旧换新|报废|置换金|增换购|焕新/;
var RE_SVC = /质保|保修|保养|首保|流量|充电|补能|电卡|救援|OTA|无忧|保险|NOA|ADS|辅助|领航|车机|取送车|代步|延保|车损|闪充|换电|网联|智联|座舱|泊车|导航|语音|售后|出行|等待礼|提车权|电池|免费使用|贵宾|管家|自燃|包赔|赔付/;
var RE_EQP = /选装|选配|配置|升级|赠送|获赠|套装|座椅|轮毂|轮圈|车色|外观|内饰|冰箱|脚垫|精品|装备|礼包|加装|音响|悬架|外饰|车漆|标配|头枕|贴膜|太阳膜|改装|踏板|附件|车模|床垫|半价|防晕车|电动门|支架|按键/;
var RE_CASH = /现金|尾款|立减|减免|红包|让利|挂牌|购车补贴|购车权益|购置税|订金|定金|膨胀|补贴|降价|直降|直减|折让|基金|车款|油卡|购物卡|京东卡|优惠/;
var FORM_WORDS = [["points", /积分/], ["finance", RE_FIN], ["service", RE_SVC], ["tradein", RE_TIN], ["equip", RE_EQP], ["cash", RE_CASH]];
function perkForm(p) {
  var title = String(p.title || ""), s = title + " " + String(p.value || ""), best = -1, hit = "other", i, at;
  if (p.type === "finance") return "finance";
  if (p.type === "tradein") return "tradein";
  if (RE_SVC_TITLE.test(title)) return "service";
  if (RE_PRICE.test(title) || RE_CASH_TITLE.test(title) || /价$/.test(title)) return "cash";
  if (RE_EQP_TITLE.test(title)) return "equip";
  if (/基金/.test(s)) return "cash";
  for (i = 0; i < FORM_WORDS.length; i++) {
    at = s.search(FORM_WORDS[i][1]);
    if (at >= 0 && best < 0) { best = at; hit = FORM_WORDS[i][0]; }
  }
  if (best >= 0) return hit;
  if (p.type === "repurchase" && /\d/.test(s)) return "cash";
  return "other";
}
function dayNum(d) { return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }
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
/* 有效期里写明白的开始日：只认“2026-10-01 至 …”这一种写法，别的留空 */
function startDate(when) {
  var m = String(when || "").match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*至/);
  return m ? m[1] + "-" + m[2] + "-" + m[3] : "";
}
function polGrade(p) {
  var a = false, b = false, media = false;
  [p.quoteSrc, p.src].forEach(function (id) {
    var s = id && D.sources[id];
    if (!s) return;
    if (s.grade === "A") a = true; else if (s.grade === "B") b = true; else media = true;
  });
  return a && b ? "AB" : a ? "A" : b ? "B" : media ? "media" : "";
}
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
          url: "https://car.autohome.com.cn/price/series-" + s.id + ".html", pending: true, ah: s.id,
          policies: [], bundles: [], matrixTodo: [], history: [], issues: [], updated: data.fetchedAt || "", listed: true
        });
      });
    });
    b.groups = groups;
  });
}
function applyCollected(C) {
  if (!C || !C.models) return;
  if (C.asOf && C.asOf > D.asOf) D.asOf = C.asOf;
  var byId = {};
  D.models.forEach(function (m) { byId[m.id] = m; });
  Object.keys(C.sources || {}).forEach(function (k) { D.sources[k] = C.sources[k]; });
  Object.keys(C.brandPolicies || {}).forEach(function (k) {
    D.brandPolicies[k] = (D.brandPolicies[k] || []).concat((C.brandPolicies[k] || []).filter(function (p) { return D.types[p.type] && p.value; }).map(clone));
  });
  Object.keys(C.models || {}).forEach(function (k) {
    var m = byId[k], c = C.models[k], pols = (c.policies || []).filter(function (p) { return D.types[p.type] && p.value; });
    if (!m || !pols.length) return;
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
  applyValidity(C);
}
var BENZ_URL = "https://www.mercedes-benz.com.cn/vehicles/";
function span(s) {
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

/* ---------- 跑起来：和网站打开时一样，先补车型清单，再挂采集到的政策 ---------- */
buildExtra(JSON.parse(fs.readFileSync(SITE + "data/autohome-lineups.json", "utf8")));
applyCollected(JSON.parse(fs.readFileSync(SITE + "data/collected.json", "utf8")));
D.brands.forEach(function (b) { b.tier = tier(b); });

/* ---------- 建表 ---------- */
function sha(s) { return crypto.createHash("sha256").update(String(s), "utf8").digest("hex"); }
function pad(n) { return (n < 10 ? "0" : "") + n; }
function iso(d) { return d ? d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) : ""; }
function campName(b) { var c = (D.camps || []).filter(function (x) { return x.id === b.camp; })[0]; return c ? c.name : ""; }
function priceMin(p) { var m = String(p || "").match(/(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : null; }
function levelOf(g) { return g === "A" || g === "AB" ? "官方" : g === "B" ? "门店挂牌" : "其他"; }
var SCOPE_RANK = { "全系通用": 3, "政策包": 2, "车型专属": 1 };

var brands = D.brands.map(function (b) {
  return {
    id: b.id, name: b.name, segment: SEG_NAME[segOf(b)], faction: campName(b), sales_month: b.sales == null ? "" : "2026-10",
    monthly_sales: b.sales == null ? null : b.sales, sales_rank: b.rank == null ? null : b.rank,
    source_status: b.tier === 0 ? "有官方原文" : b.tier === 1 ? "只有门店挂牌等" : b.tier === 2 ? "还没查" : "查过，都没有", tier: b.tier
  };
});

var vehicles = D.models.map(function (m) {
  return {
    id: m.id, brand_id: m.brand, name: displayName(m), raw_name: m.name || "", lineup_name: m.lineupName || "", short: m.short || "",
    group: m.group || "", level: m.level || "", energy_type: m.energy || "",           /* 能源类型只有汽车之家车型大全带，官网清单没有的留空 */
    price_text: m.price || "", price_min_wan: priceMin(m.price), price_source: m.price ? (m.ah ? "汽车之家车型大全" : "品牌官网车型清单") : "",
    imported: !!m.imported, url: m.url || "", official_url: m.official ? m.official.url : "", pending: !!m.pending
  };
});

var policies = [], byKey = {}, links = {}, linkList = [], srcUsed = {};
D.models.forEach(function (m) {
  basePolicies(m).forEach(function (p) {
    var at = p.brandLevel ? "全系通用" : p.bundle ? "政策包" : "车型专属";
    /* 同一个品牌里 场景 + 标题 + 内容 + 有效期 都相同的是同一条政策（出处不同也并成一条，出处都留着），挂在各款车型上 */
    var key = [m.brand, p.type, p.title, p.value, p.when].join("|"), r = byKey[key];
    if (!r) {
      var g = polGrade(p), e = endDate(p.when), dd = e ? new Date(e.y, e.m - 1, e.d) : null;
      r = byKey[key] = {
        id: "p" + sha(key).slice(0, 12), content_hash: sha([p.type, p.title, p.value, p.when].join("|")).slice(0, 16),
        brand_id: m.brand, scene: p.type, form: perkForm(p), title: String(p.title || ""), content: String(p.value || ""),
        quote: p.quote || [], variant: p.variant || "", validity_text: String(p.when || ""), start_date: startDate(p.when), end_date: dd ? iso(dd) : "",
        status: p.status || "active", source_level: levelOf(g), source_type: "", applicability_scope: at, bundle_name: p.bundleName || "",
        cell: p.cell === undefined ? "" : String(p.cell), brief: String(p.brief || ""), who: p.who || null, sources: [], snapshot_date: D.asOf,
        amounts: []
      };
      r.amounts = amounts.parseAmounts({ title: r.title, content: r.content, scene: r.scene, form: r.form });
      policies.push(r);
    }
    if (SCOPE_RANK[at] > SCOPE_RANK[r.applicability_scope]) r.applicability_scope = at;
    [p.quoteSrc, p.src].concat(p.extraSrc || []).forEach(function (id) {
      if (!id || r.sources.indexOf(id) >= 0) return;
      var s = D.sources[id];
      if (!s) return;
      r.sources.push(id); srcUsed[id] = 1;
    });
    var lk = r.id + "|" + m.id;
    if (!links[lk]) { links[lk] = 1; linkList.push({ policy_id: r.id, vehicle_id: m.id, applicability_type: at }); }
  });
});
/* 来源类型：这条政策的出处都是什么类型（官网原话、官网接口、经销商挂牌、媒体报道…），几种不一样的用逗号连起来 */
policies.forEach(function (r) {
  var kinds = [];
  r.sources.forEach(function (id) { var k = D.sources[id].kind || ""; if (kinds.indexOf(k) < 0) kinds.push(k); });
  r.source_type = kinds.join("、");
});
var sources = Object.keys(srcUsed).sort().map(function (id) {
  var s = D.sources[id];
  return { id: id, label: s.label || "", url: s.url || "", at: s.at || "", grade: s.grade || "", kind: s.kind || "" };
});

var active = policies.filter(function (p) { return p.status === "active"; });
var db = {
  meta: {
    snapshot_id: D.asOf, snapshot_date: D.asOf, built_at: new Date().toISOString().slice(0, 10),
    source: "policy-radar 站点数据：policy-data.js、lineups.js、brands.js、data/collected.json（算法与 main.js 同口径）",
    scenes: TYPE_ORDER.map(function (t) { return { id: t, name: TYPE_NAME[t] }; }),
    forms: FORMS.filter(function (f) { return f[0] !== "other"; }).map(function (f) { return { id: f[0], name: f[1] }; }),
    scenes_deal: ["new", "finance", "tradein"], scenes_retain: ["repurchase", "referral", "points"]
  },
  brands: brands, vehicles: vehicles, policies: policies, policy_vehicle: linkList, sources: sources,
  camps: (D.camps || []).map(function (c) { return { id: c.id, name: c.name }; }),
  snapshots: [{
    snapshot_id: D.asOf, snapshot_date: D.asOf, brands: brands.length, vehicles: vehicles.length,
    policies_active: active.length, policies_all: policies.length, note: "首个全量截面（69 个品牌都已查过）"
  }]
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + "db.json", JSON.stringify(db));
/* 网页用的精简版 site.json：去掉原话、补充说明、金额明细和用不上的车型字段。专题页、政策详情页要用原话时再读 db.json */
fs.writeFileSync(OUT + "site.json", JSON.stringify({
  meta: db.meta, brands: brands, policy_vehicle: linkList, sources: sources,
  vehicles: vehicles.map(function (v) {
    return { id: v.id, brand_id: v.brand_id, name: v.name, level: v.level, energy_type: v.energy_type, price_text: v.price_text, url: v.url, official_url: v.official_url };
  }),
  policies: policies.map(function (p) {
    return { id: p.id, brand_id: p.brand_id, scene: p.scene, form: p.form, title: p.title, content: p.content, validity_text: p.validity_text, end_date: p.end_date,
      status: p.status, source_level: p.source_level, source_type: p.source_type, applicability_scope: p.applicability_scope, sources: p.sources };
  })
}));
/* 历史快照用的政策状态表（规格书 2.1-E）：每个数据日期一份，有了就不动。
 * 每行：政策编号、品牌、状态、来源等级、内容哈希、适用车型集合的哈希、适用车型数。下次更新后拿两份比，就能认出新增 / 修改 / 扩大 / 缩小 / 到期 / 取消 */
var polVehOf = {};
linkList.forEach(function (l) { (polVehOf[l.policy_id] = polVehOf[l.policy_id] || []).push(l.vehicle_id); });
var pf = OUT + "snapshots/" + D.asOf + "-policies.json";
if (!fs.existsSync(pf)) {
  fs.mkdirSync(OUT + "snapshots/", { recursive: true });
  fs.writeFileSync(pf, JSON.stringify({
    snapshot_id: D.asOf, snapshot_date: D.asOf,
    rows: policies.map(function (p) {
      var ids = polVehOf[p.id] || [];
      return [p.id, p.brand_id, p.status, p.source_level, p.content_hash, sha(ids.slice().sort().join(",")), ids.length];
    })
  }));
}

/* ---------- 构建结果一览 ---------- */
function countBy(list, f) { var o = {}; list.forEach(function (x) { var k = f(x); o[k] = (o[k] || 0) + 1; }); return o; }
var lv = {};
D.models.forEach(function (m) { var g = gradeOf(m); lv[g] = (lv[g] || 0) + 1; });
var withAmt = active.filter(function (p) { return p.amounts.some(function (a) { return a.amount_type; }); }).length;
console.log(JSON.stringify({
  snapshot: D.asOf, brands: brands.length, vehicles: vehicles.length, policies: policies.length, links: linkList.length, sources: sources.length,
  vehicleGrade: lv, policyStatus: countBy(policies, function (p) { return p.status; }),
  activeLevel: countBy(active, function (p) { return p.source_level; }), activeForm: countBy(active, function (p) { return p.form; }),
  activeScope: countBy(active, function (p) { return p.applicability_scope; }), sourceKind: countBy(active, function (p) { return p.source_type; }),
  energy: countBy(vehicles, function (v) { return v.energy_type || "（空）"; }), withPrice: vehicles.filter(function (v) { return v.price_text; }).length,
  activeNoValidity: active.filter(function (p) { return !p.validity_text; }).length,
  officialNoValidity: active.filter(function (p) { return p.source_level === "官方" && !p.validity_text; }).length,
  multiSource: policies.filter(function (p) { return p.sources.length > 1; }).length,
  activeWithTypedAmount: withAmt, bytes: fs.statSync(OUT + "db.json").size
}));

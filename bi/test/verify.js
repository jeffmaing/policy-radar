/* 核验：用指标引擎从底层表（按车型 ID）重新计算，和基准 Excel（bi/baseline）逐格比对；再跑一遍数据质量检查。
 * 结果写成 bi/docs/05-数据质量报告.md 和 bi/docs/06-核验基准.md，并给这个数据日期存一份指标快照（bi/data/snapshots，已有的不覆盖）。
 * 用法：node bi/test/verify.js（需要本机装了 python3 和 openpyxl：基准 Excel 由 bi/tools/excel_to_json.py 读出来）。
 *      有一格对不上就以非 0 退出。 */
"use strict";
var fs = require("fs");
var cp = require("child_process");
var ROOT = __dirname.replace(/\\/g, "/") + "/../";          /* bi/：在哪个目录检出都能跑 */
var M = require("../engine/metrics.js");
var Q = require("../engine/quality.js");
var db = JSON.parse(fs.readFileSync(ROOT + "data/db.json", "utf8"));
var snapId = db.meta.snapshot_id;
var books = JSON.parse(cp.execFileSync("python3", ["-I", "bi/tools/excel_to_json.py"], { cwd: __dirname + "/../../", encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
var base = books[snapId];
if (!base) { console.error("bi/baseline/ 里没有 " + snapId + " 的基准 Excel（权益数据-" + snapId + ".xlsx）"); process.exit(2); }
var model = M.prepare(db);

/* ---------- 逐格比对 ---------- */
var cells = 0, bad = [], perSheet = {};
function cmp(sheet, rowName, col, excel, engine) {
  cells++;
  perSheet[sheet] = perSheet[sheet] || { cells: 0, bad: 0 };
  perSheet[sheet].cells++;
  var a = excel == null || excel === "" ? "" : String(excel), b = engine == null || engine === "" ? "" : String(engine);
  if (a !== b) { perSheet[sheet].bad++; bad.push({ sheet: sheet, row: rowName, col: col, excel: a, engine: b }); }
}
function expected(st) {                  /* 一个范围（整体 / 板块 / 品牌）的全部数字，键名和 Excel 表头一致 */
  var c = st.coverage, o = {};
  o["品牌数"] = c.brands; o["车型数"] = c.vehicles; o["有官方公示的车型"] = c.official; o["只有门店挂牌的车型"] = c.dealer_only;
  o["没查到政策的车型"] = c.none_total; o["有门店挂牌的车型数"] = c.dealer_any; o["门店挂牌里是现金让利的车型数"] = c.dealer_cash;
  st.scenes.forEach(function (s) { o[s.name + "·官方公示车型数"] = s.official; o[s.name + "·含门店挂牌车型数"] = s.any; });
  st.forms.forEach(function (f) { o["官方给了" + f.name + "的车型数"] = f.vehicles; });
  return o;
}
function checkSheet(title, rows, nameCol, pick) {   /* nameCol：哪一列是行的名字；pick(行名, 行数据) 返回 { text: {列名: 值}, nums: {列名: 引擎值} } */
  var head = rows[0], n = 0;
  rows.slice(1).forEach(function (r) {
    if (!r || !r[nameCol]) return;
    var got = pick(String(r[nameCol]), r);
    if (!got) return;
    got.nums = got.nums || {}; got.text = got.text || {};
    n++;
    head.forEach(function (h, i) {
      if (!h) return;
      if (h in got.nums) cmp(title, r[nameCol], h, r[i], got.nums[h]);
      else if (h in got.text) cmp(title, r[nameCol], h, r[i], got.text[h]);
    });
  });
  return n;
}

/* 分板块汇总 */
var segRows = checkSheet("分板块汇总", base["分板块汇总"], 0, function (name) {
  var st = M.fullStats(model, name === "整体" ? {} : { segment: name });
  return { nums: expected(st) };
});
/* 品牌覆盖 */
var brandByName = {};
db.brands.forEach(function (b) { brandByName[b.name] = b; });
var brandRows = checkSheet("品牌覆盖", base["品牌覆盖"], base["品牌覆盖"][0].indexOf("品牌"), function (name) {
  var b = brandByName[name];
  if (!b) return null;
  var st = M.fullStats(model, { brand: b.id });
  return { nums: expected(st), text: { "板块": b.segment, "品牌": b.name, "阵营": b.faction, "10 月销量（辆）": b.monthly_sales, "10 月名次": b.sales_rank, "来源情况": b.source_status } };
});
/* 政策明细：每一行都要能在库里找到同一条（品牌 + 场景 + 形态 + 标题 + 内容 + 有效期），级别一致，适用车型是库里那条的子集 */
var FORM_OTHER = { other: "其他" };
var polIdx = {};
db.policies.forEach(function (p) {
  var k = [model.brand[p.brand_id].name, model.sceneName[p.scene], model.formName[p.form] || FORM_OTHER[p.form], p.title, p.content, p.validity_text].join("|");
  (polIdx[k] = polIdx[k] || []).push(p);
});
var pol = { rows: 0, found: 0, missing: [], level: [], names: [], scope: 0 };
var pHead = base["政策明细"][0], pCol = function (h) { return pHead.indexOf(h); };
base["政策明细"].slice(1).forEach(function (r) {
  if (!r || !r[pCol("品牌")]) return;
  pol.rows++;
  var g = function (h) { return r[pCol(h)] == null ? "" : String(r[pCol(h)]); };
  var k = [g("品牌"), g("场景"), g("形态"), g("权益标题"), g("权益内容"), g("有效期")].join("|"), list = polIdx[k];
  if (!list) { pol.missing.push(k.slice(0, 80)); return; }
  var p = list.filter(function (x) { return x.source_level === g("级别"); })[0] || list[0];
  pol.found++;
  if (p.source_level !== g("级别")) pol.level.push(g("品牌") + " · " + g("权益标题"));
  if (p.applicability_scope !== g("适用范围")) pol.scope++;
  var names = {};
  (model.polVeh[p.id] || []).forEach(function (id) { names[model.veh[id].name] = 1; });
  var miss = g("适用车型").split("、").filter(function (n) { return n && !names[n]; });
  if (miss.length || Number(g("适用车型数")) > (model.polVeh[p.id] || []).length) pol.names.push(g("品牌") + " · " + g("权益标题") + "：" + miss.join("、"));
});
perSheet["政策明细"] = { cells: pol.rows * 3, bad: pol.missing.length + pol.level.length + pol.names.length };

/* ---------- 引擎自身的不变量 ---------- */
var ind = M.fullStats(model, {}), segs = {}, inv = [];
M.SEGMENTS.forEach(function (s) { segs[s] = M.fullStats(model, { segment: s }); });
function invariant(name, ok) { if (!ok) inv.push(name); }
["official", "dealer_only", "none_total", "vehicles"].forEach(function (k) {
  invariant("四个板块的 " + k + " 之和应等于整体", M.SEGMENTS.reduce(function (a, s) { return a + segs[s].coverage[k]; }, 0) === ind.coverage[k]);
});
invariant("三种车型状态互斥、合计等于全部车型", ind.coverage.official + ind.coverage.dealer_only + ind.coverage.none_total === ind.coverage.vehicles);
ind.scenes.forEach(function (s) { invariant(s.name + "：官方覆盖不应多于含门店覆盖", s.official <= s.any); });
ind.forms.forEach(function (f) { invariant(f.name + "：车型数不应多于有官方公示的车型", f.vehicles <= ind.coverage.official); });
var svc = segs["新能源"].forms.filter(function (f) { return f.id === "service"; })[0], svcInd = ind.forms.filter(function (f) { return f.id === "service"; })[0];
invariant("相对指数示例：新能源用车服务 77.4%，行业 51.3%，指数约 151", Math.round(svc.rate * 1000) / 10 === 77.4 && Math.round(svcInd.rate * 1000) / 10 === 51.3 && Math.round(svc.rate / svcInd.rate * 100) === 151);

/* ---------- 指标快照：每个数据日期一份，有了就不动 ---------- */
var snapFile = ROOT + "data/snapshots/" + snapId + ".json", snapNote;
if (fs.existsSync(snapFile)) snapNote = "已有，未覆盖";
else { fs.writeFileSync(snapFile, JSON.stringify(M.snapshotMetrics(model))); snapNote = "新建"; }
var snaps = fs.readdirSync(ROOT + "data/snapshots/").filter(function (f) { return /\.json$/.test(f); });

/* ---------- 数据质量 ---------- */
var today = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
var todayIso = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());
var qual = Q.run(db, model, todayIso, 50);
fs.writeFileSync(ROOT + "data/quality.json", JSON.stringify(qual));

/* ---------- 写报告 ---------- */
function f(n) { return n == null ? "—" : (typeof n === "number" && !Math.round(n * 1000 % 1000) ? String(Math.round(n)) : String(Math.round(n * 10) / 10)); }
function pc(r) { return r == null ? "—" : Math.round(r * 1000) / 10 + "%"; }
function ix(v) { return v == null ? "—" : Math.round(v); }
var active = db.policies.filter(function (p) { return p.status === "active"; });
var lv = {};
active.forEach(function (p) { lv[p.source_level] = (lv[p.source_level] || 0) + 1; });

var qmd = "# 数据质量报告\n\n" +
  "- 数据基准日：" + snapId + "；检查日期：" + todayIso + "\n" +
  "- 库里的规模：品牌 " + db.brands.length + "、车型 " + db.vehicles.length + "、政策 " + db.policies.length + " 条（现行 " + active.length + " 条 = 官方 " + (lv["官方"] || 0) + " + 门店挂牌 " + (lv["门店挂牌"] || 0) + " + 其他 " + (lv["其他"] || 0) + "）、政策—车型关联 " + db.policy_vehicle.length + " 条、出处 " + db.sources.length + " 个\n" +
  "- 检查项按规格书 11.1；“警告”是数据错误，“提示”是需要知道的事实或局限\n\n" +
  "## 一、检查结果\n\n| 编号 | 检查项 | 级别 | 数量 |\n|---|---|---|---|\n" +
  qual.checks.map(function (c) { return "| " + c.id + " | " + c.name + " | " + c.level + " | " + c.count + " |"; }).join("\n") + "\n\n" +
  "## 二、各项说明和具体记录（每项最多列前 " + 50 + " 条，完整记录在 bi/data/quality.json）\n\n" +
  qual.checks.map(function (c) {
    return "### " + c.id + " " + c.name + "（" + c.count + "）\n\n" + (c.note ? c.note + "\n\n" : "") + (c.items.length ? c.items.map(function (i) { return "- " + i.text; }).join("\n") + "\n\n" : "没有记录。\n\n");
  }).join("") +
  "## 三、已知限制（规格书 11.2，平台上必须体现）\n\n" +
  "1. 不是所有品牌都能查到官方原文：" + db.brands.filter(function (b) { return b.tier === 0; }).length + " 个品牌有官方原文，" + db.brands.filter(function (b) { return b.tier !== 0; }).length + " 个只有门店挂牌或媒体报道。\n" +
  "2. 没查到不代表品牌没有给：车型 " + ind.coverage.vehicles + " 款里有官方公示的 " + ind.coverage.official + " 款，只有门店挂牌的 " + ind.coverage.dealer_only + " 款，没查到的 " + ind.coverage.none_total + " 款。再购、推荐、积分很多品牌只在 App 里发。\n" +
  "3. 门店挂牌来自北京等地部分门店的报价，是抽样，不代表全国。\n" +
  "4. 金额只做了识别、没有归一，也没有和车价比较；带类型的金额才能用，类型是“无法确定”的不能当优惠金额。\n" +
  "5. 六种形态由关键词规则自动归类，抽查 120 条对 116 条，仍需人工校验。\n" +
  "6. 这是 " + snapId + " 的截面，现行政策里 " + qual.checks.filter(function (c) { return c.id === "Q05b"; })[0].count + " 条在 30 天内到期。\n" +
  "7. 政策明细里有 “其他” 形态 " + active.filter(function (p) { return p.form === "other"; }).length + " 条、“其他”来源 " + (lv["其他"] || 0) + " 条，不进统计，需要单独复核。\n" +
  "8. 能源类型只有汽车之家车型大全带的 " + db.vehicles.filter(function (v) { return v.energy_type; }).length + " 款车有，官网清单上的 " + db.vehicles.filter(function (v) { return !v.energy_type; }).length + " 款留空，没有按车名猜。\n";
fs.writeFileSync(ROOT + "docs/05-数据质量报告.md", qmd);

function rowOf(st) {
  var c = st.coverage, g = st.groups;
  return "| " + st.scope.name + " | " + c.brands + " | " + c.vehicles + " | " + c.official + " | " + pc(c.official_rate) + " | " + c.dealer_only + " | " + c.none_total + " | " + pc(c.visible_rate) + " | " + pc(g.deal.official_rate) + " | " + pc(g.retain.official_rate) + " |";
}
function lineOf(title, list) { return "| " + title + " |" + list.map(function (x) { return " " + x + " |"; }).join("") + "\n"; }
var all = [ind].concat(M.SEGMENTS.map(function (s) { return segs[s]; }));
var vmd = "# 数据核验基准\n\n" +
  "- 基准文件：bi/baseline/权益数据-" + snapId + ".xlsx（" + snapId + " 数据，四张表：说明、分板块汇总、品牌覆盖、政策明细）\n" +
  "- 核对方法：指标引擎从库里的底层表按车型 ID 重新计算（bi/engine/metrics.js），和 Excel 逐格比对。Excel 只当核验基准，不当数据源——库里比它多了车型编号、出处链接、原话、已结束和待确认的政策。\n" +
  "- 核对日期：" + todayIso + "；指标快照 " + snapId + ".json：" + snapNote + "（现有快照 " + snaps.length + " 份）\n\n" +
  "## 一、结果\n\n| 表 | 核对格数 | 不一致 |\n|---|---|---|\n" +
  Object.keys(perSheet).map(function (k) { return "| " + k + " | " + perSheet[k].cells + " | " + perSheet[k].bad + " |"; }).join("\n") + "\n\n" +
  (bad.length ? "不一致的格（前 30 条）：\n\n| 表 | 行 | 列 | Excel | 引擎 |\n|---|---|---|---|---|\n" + bad.slice(0, 30).map(function (b) { return "| " + b.sheet + " | " + b.row + " | " + b.col + " | " + b.excel + " | " + b.engine + " |"; }).join("\n") + "\n\n" : "分板块汇总、品牌覆盖两张表逐格一致。\n\n") +
  "政策明细：" + pol.rows + " 行，在库里找到同一条的 " + pol.found + " 行，找不到的 " + pol.missing.length + " 行，级别不一致 " + pol.level.length + " 行，适用车型对不上 " + pol.names.length + " 行。适用范围写法不同的 " + pol.scope + " 行（库按“同一条政策挂在哪几款车上”合并了出处不同、文字相同的记录，范围取最宽的）。\n\n" +
  "引擎不变量：" + (inv.length ? inv.join("；") : "全部通过") + "。\n\n" +
  "## 二、首页必须出现的数（引擎算出）\n\n" +
  "| 范围 | 品牌数 | 车型数 | 有官方公示 | 官方覆盖率 | 只有门店挂牌 | 没查到 | 综合可见率 | 即时成交覆盖率 | 存量经营覆盖率 |\n|---|---|---|---|---|---|---|---|---|---|\n" +
  all.map(rowOf).join("\n") + "\n\n" +
  "即时成交 = 新购权益 ∪ 金融方案 ∪ 置换补贴；存量经营 = 再购权益 ∪ 好友推荐 ∪ 会员积分；都按车型去重，分母是范围内全部车型。\n\n" +
  "### 六类场景：官方覆盖率（分母 = 全部车型）\n\n| 场景 |" + all.map(function (s) { return " " + s.scope.name + " |"; }).join("") + "\n|---|" + all.map(function () { return "---|"; }).join("") + "\n" +
  ind.scenes.map(function (s) { var i = ind.scenes.indexOf(s); return lineOf(s.name, all.map(function (st) { return pc(st.scenes[i].official_rate) + "（" + st.scenes[i].official + "）"; })); }).join("") + "\n" +
  "### 六种形态：有官方公示的车型里的覆盖率（可重叠）\n\n| 形态 |" + all.map(function (s) { return " " + s.scope.name + " |"; }).join("") + "\n|---|" + all.map(function () { return "---|"; }).join("") + "\n" +
  ind.forms.map(function (s, i) { return lineOf(s.name, all.map(function (st) { return pc(st.forms[i].rate) + "（" + st.forms[i].vehicles + "）"; })); }).join("") + "\n" +
  "### 板块相对行业指数（行业 = 100）\n\n| 指标 |" + M.SEGMENTS.map(function (s) { return " " + s + " |"; }).join("") + "\n|---|" + M.SEGMENTS.map(function () { return "---|"; }).join("") + "\n" +
  ind.scenes.map(function (s, i) { return lineOf("场景 · " + s.name, M.SEGMENTS.map(function (s2) { return ix(segs[s2].scenes[i].official_rate / s.official_rate * 100); })); }).join("") +
  ind.forms.map(function (s, i) { return lineOf("形态 · " + s.name, M.SEGMENTS.map(function (s2) { return ix(segs[s2].forms[i].rate / s.rate * 100); })); }).join("") + "\n" +
  "## 三、口径\n\n" +
  "- 车型状态三种、互斥：有官方公示（挂着至少一条官方来源的现行政策）/ 只有门店挂牌 / 没查到（什么都没有，或只有媒体报道）。\n" +
  "- 官方 = A 级来源（官网原文、官网接口、官方海报文字识别、官方 App 说明）；门店挂牌 = 汽车之家上经销商或直营门店发布的报价。\n" +
  "- 政策按“品牌 + 场景 + 标题 + 内容 + 有效期”合并，同一条挂在多款车上只在库里存一条、用关联表挂车；所以库里有 " + active.length + " 条现行政策，Excel 里是 " + pol.rows + " 行（Excel 没合并出处不同的记录）。\n" +
  "- 形态覆盖率分母是有官方公示的车型；场景覆盖率分母是范围内全部车型。\n";
fs.writeFileSync(ROOT + "docs/06-核验基准.md", vmd);

console.log(JSON.stringify({
  snapshot: snapId, rowsChecked: { seg: segRows, brands: brandRows, policies: pol.rows }, cells: cells, mismatched: bad.length,
  perSheet: perSheet, bad: bad.slice(0, 20),
  policyDetail: { rows: pol.rows, found: pol.found, missing: pol.missing.length, level: pol.level.length, names: pol.names.length, scopeDiff: pol.scope, missingSample: pol.missing.slice(0, 5), nameSample: pol.names.slice(0, 5) },
  invariants: inv, snapshotFile: snapNote, snapshots: snaps,
  quality: qual.checks.map(function (c) { return c.id + ":" + c.count; })
}, null, 1));
process.exit(bad.length || inv.length || pol.missing.length || pol.level.length || pol.names.length ? 1 : 0);

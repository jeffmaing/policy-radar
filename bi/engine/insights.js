/* 自动洞察：按规格书第 10 节的规则识别值得关注的行业现象。
 *   A 高覆盖权益  B 品牌集中  C 政策组合  D 客户经营  E 来源差异  F 差异化案例  G 政策到期
 *   另加一条 S 结构：成交端和存量端的政策资源分布（BI-01 的核心问题）。
 * 只引用指标引擎（BIMetrics）算出的数；每条带 标题、事实、比较、解释、证据、限制、下钻入口。
 * 解释一律写“可能反映”，不写因果，不编造品牌意图。浏览器里挂成 window.BIInsights，Node 里用 require 加载。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BIInsights = api;
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  function pct(r) { return r == null ? "—" : Math.round(r * 1000) / 10 + "%"; }
  function num(x) { return String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function idx(r) { return r == null ? "—" : Math.round(r); }
  function days(a, b) { return Math.round((Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00")) / 86400000); }
  var LIMIT = "只说明公开公示的比例，不说明力度大小；没查到不代表品牌没给。";
  /* 挑“权益搭得最满”的品牌时，至少要有这么多款车有官方公示——车少的品牌容易把每款车的覆盖数做高 */
  var MIN_CASE = 5;
  var MEANING = {
    "scene:new": "可能反映：这类品牌更倾向在下订、提车环节直接给优惠和赠送。",
    "scene:finance": "可能反映：更依赖金融方案降低购车门槛。",
    "scene:tradein": "可能反映：置换是这类品牌争取换购客户的主要手段。",
    "scene:repurchase": "可能反映：老车主复购、增购在公开政策里占一席之地。",
    "scene:referral": "可能反映：把老客户推荐当成一条获客渠道。",
    "scene:points": "可能反映：有公开的积分体系，并和购车挂钩。",
    "form:cash": "可能反映：直接让利是常用手段。",
    "form:tradein": "可能反映：置换补贴是普遍配置。",
    "form:finance": "可能反映：金融方案几乎人人都有——但其中有常规贷款产品，不一定是让利。",
    "form:equip": "可能反映：用选装、车色这类配置赠送做差异化，而不是直接降价。",
    "form:service": "可能反映：质保、保养、充电、流量这类用车权益是标配做法。",
    "form:points": "可能反映：积分被拿来当购车、推荐、复购的奖励。"
  };
  var EXTRA = {
    "scene:finance": "金融方案里既有 0 息、贴息，也有常规贷款产品，覆盖率高不等于让利大。",
    "scene:repurchase": "再购权益很多品牌只在 App 里发，公开渠道的数偏低。",
    "scene:referral": "好友推荐很多品牌只在 App 里发，公开渠道的数偏低。",
    "scene:points": "会员积分很多品牌只在 App 里发，公开渠道的数偏低。",
    "form:points": "会员积分很多品牌只在 App 里发，公开渠道的数偏低。",
    "form:tradein": "有的品牌写的是国家以旧换新补贴，不是厂家自己出的。"
  };

  /* M：指标引擎；model：M.prepare 的结果；filter：{ segment, brand }；today：YYYY-MM-DD，算到期用 */
  function build(M, model, filter, today) {
    filter = filter || {};
    var ind = M.fullStats(model, {}), out = [], cases = [];
    var segs = filter.segment ? [filter.segment] : M.SEGMENTS.slice();
    var active = model.db.policies.filter(function (p) { return p.status === "active"; });
    function linked(p) { return (model.polVeh[p.id] || []).length; }
    function push(o) { out.push(o); }
    function segOfPolicy(p) { return model.brand[p.brand_id].segment; }

    /* ---------- S 结构：成交端和存量端 ---------- */
    if (!filter.brand) {
      var s0 = filter.segment ? M.fullStats(model, filter) : ind, g = s0.groups, gn = ind.groups, scopeName = filter.segment || "全行业";
      push({
        rule: "S", priority: 1,
        title: filter.segment ? scopeName + "：即时成交政策覆盖 " + pct(g.deal.official_rate) + " 的车型，存量客户经营只有 " + pct(g.retain.official_rate)
                              : "政策资源压在成交端：有官方即时成交政策的车型占 " + pct(g.deal.official_rate) + "，有存量客户经营政策的只占 " + pct(g.retain.official_rate),
        fact: scopeName + " " + num(s0.coverage.vehicles) + " 款车里，" + num(g.deal.official) + " 款（" + pct(g.deal.official_rate) + "）有官方的即时成交政策（新购权益、金融方案、置换补贴至少一样），" +
          num(g.retain.official) + " 款（" + pct(g.retain.official_rate) + "）有官方的存量客户经营政策（再购权益、好友推荐、会员积分至少一样）；算上门店挂牌，即时成交覆盖 " + num(g.deal.any) + " 款（" + pct(g.deal.visible_rate) + "）。",
        benchmark: "两组都有的 " + num(g.both) + " 款，只有存量经营的 " + num(g.retain_only) + " 款，两组都没有的 " + num(g.neither) + " 款。" +
          (filter.segment ? "行业：即时成交 " + pct(gn.deal.official_rate) + "，存量经营 " + pct(gn.retain.official_rate) + "。" : ""),
        interpretation: "可能反映：多数厂家的公开政策以促成当期成交为主；老客户经营要么放在 App 或私域里，要么只在一部分品牌里成体系。",
        limitations: "“没查到”不等于“没给”：再购、推荐、积分很多品牌只在 App 里发，存量端的真实覆盖可能更高。",
        drill: { type: "scene", id: "new" }, related_brands: [], evidence: { scenes: M.RETAIN.slice() }
      });
    }

    /* ---------- A 高覆盖权益：某板块某种权益的覆盖率明显高于行业 ---------- */
    if (!filter.brand) {
      var a = [];
      segs.forEach(function (seg) {
        var st = M.fullStats(model, { segment: seg }), list = [];
        st.scenes.forEach(function (s, i) {
          var b = ind.scenes[i];
          if (s.official >= 5 && b.official_rate) list.push({ kind: "scene", id: s.id, name: s.name, cnt: s.official, den: st.coverage.vehicles, rate: s.official_rate, indRate: b.official_rate, indCnt: b.official, indDen: ind.coverage.vehicles, ratio: s.official_rate / b.official_rate });
        });
        st.forms.forEach(function (f, i) {
          var b = ind.forms[i];
          if (f.vehicles >= 5 && b.rate) list.push({ kind: "form", id: f.id, name: f.name, cnt: f.vehicles, den: st.coverage.official, rate: f.rate, indRate: b.rate, indCnt: b.vehicles, indDen: ind.coverage.official, ratio: f.rate / b.rate });
        });
        list.filter(function (x) { return x.ratio >= 1.4; }).sort(function (x, y) { return y.ratio - x.ratio; }).slice(0, 2).forEach(function (x) { x.seg = seg; a.push(x); });
      });
      a.sort(function (x, y) { return y.ratio - x.ratio; });
      a.slice(0, filter.segment ? 2 : 6).forEach(function (x, i) {
        var c = M.contribution(model, { segment: x.seg, dimension: x.kind, key: x.id });
        push({
          rule: "A", priority: 2 + i * 0.01,
          title: x.seg + "更常用" + x.name + "：覆盖率 " + pct(x.rate) + "，是行业平均的 " + Math.round(x.ratio * 100) / 100 + " 倍",
          fact: x.seg + (x.kind === "scene" ? " " : " 有官方公示的 ") + num(x.den) + " 款车里，" + num(x.cnt) + " 款" + (x.kind === "scene" ? "官方公示了" : "给了") + x.name + "（" + pct(x.rate) + "）。",
          benchmark: "行业 " + pct(x.indRate) + "（" + num(x.indCnt) + " / " + num(x.indDen) + "），相对指数 " + idx(x.ratio * 100) + "（行业 = 100）。",
          interpretation: MEANING[x.kind + ":" + x.id] || "",
          limitations: LIMIT + (EXTRA[x.kind + ":" + x.id] ? " " + EXTRA[x.kind + ":" + x.id] : "") + (c.top_share >= 0.5 ? " 这一项里 " + c.top.name + " 一家占 " + pct(c.top_share) + "，见“品牌集中”。" : ""),
          drill: { type: x.kind, id: x.id, segment: x.seg },
          related_brands: c.list.slice(0, 3).map(function (b) { return { id: b.brand_id, name: b.name, vehicles: b.vehicles, share: b.share }; }),
          evidence: { segment: x.seg, dimension: x.kind, key: x.id }
        });
      });
    }

    /* ---------- B 品牌集中：某板块某项权益是不是一家说了算 ---------- */
    if (!filter.brand) {
      var b0 = [];
      segs.forEach(function (seg) {
        var st = M.fullStats(model, { segment: seg });
        st.scenes.concat([]).forEach(function (s) {
          var c = M.contribution(model, { segment: seg, dimension: "scene", key: s.id });
          if (c.total >= 5 && c.top_share >= 0.5) b0.push({ seg: seg, kind: "scene", id: s.id, name: s.name, c: c, rate: s.official_rate, den: st.coverage.vehicles });
        });
        st.forms.forEach(function (f) {
          var c = M.contribution(model, { segment: seg, dimension: "form", key: f.id });
          if (c.total >= 5 && c.top_share >= 0.5) b0.push({ seg: seg, kind: "form", id: f.id, name: f.name, c: c, rate: f.rate, den: st.coverage.official });
        });
      });
      b0.sort(function (x, y) { return y.c.top_share - x.c.top_share; });
      /* 同一个板块、同一家品牌主导了好几项的，并成一条（场景和它的形态往往是同一批车）；
       * 名字重叠的那一项不再重复列（场景“会员积分”和形态“积分”），换了维度的标明“形态 / 场景” */
      var b1 = [], bSeen = {};
      b0.forEach(function (x) {
        var k = x.seg + "|" + x.c.top.brand_id;
        if (bSeen[k]) {
          var main = bSeen[k], dup = main.name.indexOf(x.name) >= 0 || x.name.indexOf(main.name) >= 0;
          if (!dup && x.c.top_share >= 0.6 && main.also.length < 3) main.also.push(x.name + (x.kind === main.kind ? "" : x.kind === "form" ? "形态" : "场景") + " " + pct(x.c.top_share));
          return;
        }
        x.also = []; bSeen[k] = x; b1.push(x);
      });
      b1.slice(0, filter.segment ? 3 : 5).forEach(function (x, i) {
        var topBrand = M.fullStats(model, { brand: x.c.top.brand_id }), topDen = x.kind === "scene" ? topBrand.coverage.vehicles : topBrand.coverage.official;
        var rest = x.c.total - x.c.top.vehicles, restDen = x.den - topDen, restBrands = x.c.brands - 1;
        push({
          rule: "B", priority: 3 + i * 0.01,
          title: x.seg + "的" + x.name + "由一家主导：" + x.c.top.name + " 占 " + pct(x.c.top_share) + (x.also.length ? "（" + x.also.join("，") + "）" : ""),
          fact: x.seg + "官方覆盖" + x.name + "的 " + num(x.c.total) + " 款车里，" + x.c.top.name + " " + num(x.c.top.vehicles) + " 款（" + pct(x.c.top_share) + "）；" + (restBrands > 0 ? "其余 " + restBrands + " 个品牌合计 " + num(rest) + " 款。" : "没有第二家品牌公示这项权益。"),
          benchmark: "去掉" + x.c.top.name + "后，" + x.seg + "的" + x.name + "覆盖率从 " + pct(x.rate) + " 降到 " + (restDen > 0 ? pct(rest / restDen) : "—") + "。",
          interpretation: "解读" + x.seg + "时，这一项不能当成板块的普遍做法——它是" + x.c.top.name + "一家的设计。",
          limitations: LIMIT,
          drill: { type: "brand", id: x.c.top.brand_id },
          related_brands: x.c.list.slice(0, 4).map(function (b) { return { id: b.brand_id, name: b.name, vehicles: b.vehicles, share: b.share }; }),
          evidence: { segment: x.seg, dimension: x.kind, key: x.id }
        });
      });
    }

    /* ---------- E 来源差异：官方公示和门店挂牌之间 ---------- */
    (function () {
      var scopeName = filter.segment || "全行业", st = filter.segment ? M.fullStats(model, filter) : ind, c = st.coverage;
      var dealerBrands = model.db.brands.filter(function (b) { return (!filter.segment || b.segment === filter.segment) && b.tier !== 0; }).length;
      var lines = [];
      (filter.segment ? [filter.segment] : M.SEGMENTS).forEach(function (seg) {
        var x = M.fullStats(model, { segment: seg }).coverage;
        lines.push({ seg: seg, official: x.official, dealerOnly: x.dealer_only, vehicles: x.vehicles, rate: x.dealer_only_rate });
      });
      var worst = lines.slice().sort(function (x, y) { return y.rate - x.rate; })[0];
      push({
        rule: "E", priority: 4,
        title: "官网和门店是两套语言：" + num(c.dealer_any) + " 款有门店挂牌的车里，" + num(c.dealer_cash) + " 款挂牌的是现金让利",
        fact: scopeName + "：" + num(c.official) + " 款车有官方公示的政策，" + num(c.dealer_only) + " 款只在门店挂牌；有门店挂牌的 " + num(c.dealer_any) + " 款车里 " + num(c.dealer_cash) + " 款的挂牌内容是现金让利。" +
          (filter.segment ? "" : dealerBrands + " 个品牌没有查到官方原文。"),
        benchmark: lines.length > 1 ? "门店挂牌占比最高的是" + worst.seg + "：" + num(worst.dealerOnly) + " / " + num(worst.vehicles) + " 款（" + pct(worst.rate) + "）。" : "行业：只有门店挂牌的占 " + pct(ind.coverage.dealer_only_rate) + "。",
        interpretation: "可能反映：厂家官网公示的是权益设计，终端的实际让利由经销商自己发布。研究厂家策略看官方，看终端促销看门店，两者不能混在一起比。",
        limitations: "门店挂牌只取了北京等地部分门店，是抽样，不代表全国，也不代表实际成交价。",
        drill: { type: "source" }, related_brands: [], evidence: { coverage: c }
      });
    })();

    /* ---------- G 政策到期 ---------- */
    (function () {
      var soon = active.filter(function (p) { return p.end_date && days(today, p.end_date) >= 0 && days(today, p.end_date) <= 30 && (!filter.segment || segOfPolicy(p) === filter.segment); });
      var all = active.filter(function (p) { return !filter.segment || segOfPolicy(p) === filter.segment; });
      if (!soon.length) return;
      var byDate = {};
      soon.forEach(function (p) { byDate[p.end_date] = (byDate[p.end_date] || 0) + 1; });
      var top = Object.keys(byDate).sort(function (x, y) { return byDate[y] - byDate[x]; })[0];
      var bySeg = {};
      soon.forEach(function (p) { var s = segOfPolicy(p); bySeg[s] = (bySeg[s] || 0) + 1; });
      var noDate = all.filter(function (p) { return !p.validity_text; }).length;
      push({
        rule: "G", priority: 5,
        title: "现行政策里 " + num(soon.length) + " 条（" + pct(soon.length / all.length) + "）在 30 天内到期，其中 " + num(byDate[top]) + " 条集中在 " + top,
        fact: "按 " + today + " 算，" + num(soon.length) + " 条现行政策的结束日在 30 天内：" + Object.keys(byDate).sort().map(function (d) { return d + " " + num(byDate[d]) + " 条"; }).slice(0, 4).join("，") + "。",
        benchmark: filter.segment ? "" : "分板块：" + Object.keys(bySeg).map(function (s) { return s + " " + num(bySeg[s]) + " 条"; }).join("，") + "。",
        interpretation: "这批政策到期后是续、是改还是停，要等下一次采集才知道；跨月比较时要把这一批单独看。",
        limitations: "另有 " + num(noDate) + " 条现行政策没有写有效期，不在上面的数里。",
        drill: { type: "expiry", ids: soon.slice().sort(function (x, y) { return x.end_date < y.end_date ? -1 : 1; }).slice(0, 60).map(function (p) { return p.id; }) },
        related_brands: [], evidence: { policy_ids: soon.slice(0, 60).map(function (p) { return p.id; }) }
      });
    })();

    /* ---------- C 政策组合：哪些品牌把多种权益搭着给 ---------- */
    if (!filter.brand) {
      var bs = M.brandStats(model, filter).filter(function (b) { return b.coverage.official >= MIN_CASE; });
      var top = bs.slice().sort(function (x, y) { return (y.richness.form_mean + y.richness.scene_mean) - (x.richness.form_mean + x.richness.scene_mean); }).slice(0, 3);
      if (top.length) {
        var co = M.cooccurrence(model, {}).filter(function (x) { return x.kind === "scene" && x.both >= 20; });
        var ret = co.filter(function (x) { return M.RETAIN.indexOf(x.a) >= 0 && M.RETAIN.indexOf(x.b) >= 0; });
        var avgLift = ret.length ? ret.reduce(function (s, x) { return s + x.lift; }, 0) / ret.length : null;
        var nt = co.filter(function (x) { return (x.a === "new" && x.b === "tradein") || (x.a === "tradein" && x.b === "new"); })[0];
        push({
          rule: "C", priority: 6,
          title: "把权益搭得最满的是 " + top.map(function (b) { return b.name; }).join("、") + "：" + top[0].name + "平均每款车覆盖 " + Math.round(top[0].richness.scene_mean * 100) / 100 + " 个场景、" + Math.round(top[0].richness.form_mean * 100) / 100 + " 种形态",
          fact: top.map(function (b) { return b.name + "（" + b.segment + "，有官方公示的 " + b.coverage.official + " 款车）平均每款车覆盖 " + (Math.round(b.richness.scene_mean * 100) / 100) + " 个场景、" + (Math.round(b.richness.form_mean * 100) / 100) + " 种形态"; }).join("；") + "。行业平均 " + (Math.round(ind.richness.scene_mean * 100) / 100) + " 个场景、" + (Math.round(ind.richness.form_mean * 100) / 100) + " 种形态。",
          benchmark: (avgLift ? "再购、推荐、积分两两之间的 Lift 平均 " + (Math.round(avgLift * 10) / 10) + "：有其一的车大多三样都有。" : "") + (nt ? " 新购权益和置换补贴同时出现的车 " + num(nt.both) + " 款，Lift " + (Math.round(nt.lift * 10) / 10) + "。" : ""),
          interpretation: "可能反映：客户经营的三个机制（复购、推荐、积分）是成套设计的，很少只做一样。共现只说明一起出现，不代表因果。",
          limitations: LIMIT + " 丰富度只数“覆盖了几样”，不衡量每样的力度。",
          drill: { type: "brand", id: top[0].brand_id },
          related_brands: top.map(function (b) { return { id: b.brand_id, name: b.name, vehicles: b.coverage.official }; }),
          evidence: { brand_ids: top.map(function (b) { return b.brand_id; }) }
        });
      }
    }

    /* ---------- D 客户经营：哪些品牌三种机制都有 ---------- */
    if (!filter.brand) {
      var all3 = M.brandStats(model, filter).filter(function (b) {
        var f = function (id) { return b.scenes.filter(function (s) { return s.id === id; })[0].official; };
        return f("repurchase") > 0 && f("referral") > 0 && f("points") > 0;
      });
      if (all3.length) {
        var bySeg = {};
        all3.forEach(function (b) { (bySeg[b.segment] = bySeg[b.segment] || []).push(b.name); });
        push({
          rule: "D", priority: 7,
          title: "再购、推荐、积分三种客户经营机制都公开公示的品牌只有 " + all3.length + " 个",
          fact: Object.keys(bySeg).map(function (s) { return s + "：" + bySeg[s].join("、"); }).join("；") + "。全行业 " + num(ind.coverage.vehicles) + " 款车里，" + num(ind.groups.retain.official) + " 款（" + pct(ind.groups.retain.official_rate) + "）至少有其中一样。",
          benchmark: "三种机制的行业官方覆盖率：再购权益 " + pct(ind.scenes[1].official_rate) + "，好友推荐 " + pct(ind.scenes[2].official_rate) + "，会员积分 " + pct(ind.scenes[5].official_rate) + "。",
          interpretation: "可能反映：客户经营成体系的只是一部分品牌，主要集中在新能源和个别豪华品牌。",
          limitations: "政策覆盖只能说明公开政策的设计，不代表实际复购率、推荐转化率或会员运营效果；很多品牌只在 App 里发。",
          drill: { type: "scene", id: "referral" },
          related_brands: all3.map(function (b) { return { id: b.brand_id, name: b.name, vehicles: b.coverage.official }; }),
          evidence: { brand_ids: all3.map(function (b) { return b.brand_id; }) }
        });
      }
    }

    /* ---------- F 差异化案例：当前样本里少见的政策设计 ---------- */
    if (!filter.brand) {
      var off = active.filter(function (p) { return p.source_level === "官方"; });
      function caseOf(kind, title, list, why) {
        if (!list.length) return;
        var bs = {};
        list.forEach(function (p) { bs[p.brand_id] = 1; });
        cases.push({ rule: "F", kind: kind, title: title, why: why, policies: list.slice().sort(function (x, y) { return linked(y) - linked(x); }).slice(0, 6).map(function (p) { return p.id; }),
          brands: Object.keys(bs).map(function (b) { return { id: b, name: model.brand[b].name }; }), count: list.length });
      }
      caseOf("双边推荐", "推荐人和被推荐人都有奖励的推荐机制", off.filter(function (p) { return p.scene === "referral" && /推荐人/.test(p.content) && /被推荐人|受邀人/.test(p.content); }),
        "双边推荐同时照顾老客户和新客户，是老带新里设计最完整的一种。");
      var rare = [];
      segs.forEach(function (seg) {
        ["repurchase", "referral", "points"].forEach(function (id) {
          var st = M.fullStats(model, { segment: seg }), s = st.scenes.filter(function (x) { return x.id === id; })[0];
          if (s.official >= 1 && s.official <= 3) off.filter(function (p) { return p.scene === id && segOfPolicy(p) === seg; }).forEach(function (p) { rare.push(p); });
        });
      });
      caseOf("板块里的少数做法", "在其所属板块里少见的老客户政策", rare, "同板块绝大多数品牌没有公开这类政策，这一家（或几款车）有，值得看它具体怎么设计的。");
      caseOf("特殊金融", "电池租用这类特殊金融方案", off.filter(function (p) { return p.scene === "finance" && /电池租用|BaaS/.test(p.title + " " + p.content); }), "把车和电池分开卖，直接拉低购车门槛。");
      caseOf("老客户用电权益", "给复购、增购车主的免费充电权益", off.filter(function (p) { return p.scene === "repurchase" && /电卡|度电|度免费|\d+\s*度/.test(p.title + " " + p.content); }), "把老客户权益落到用车成本上，而不是直接给现金。");
    }

    out.sort(function (x, y) { return x.priority - y.priority; });
    out.forEach(function (o, i) { o.insight_id = o.rule + "-" + model.snapshot_date + "-" + (i + 1); o.snapshot_id = model.snapshot_date; o.generated_at = new Date().toISOString(); });
    return { insights: out, cases: cases };
  }

  return { build: build, pct: pct, num: num, MIN_CASE: MIN_CASE };
}));

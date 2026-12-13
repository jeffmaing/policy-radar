/* BI 指标引擎：全站唯一的指标计算入口。页面、洞察规则、核验脚本都只调这里，不各自再写一套算法。
 * 输入是 bi/data/db.json 的几张表。prepare() 先给每款车算好“官方 / 门店挂牌各覆盖了哪些场景、哪些形态”，
 * 之后所有指标都从车型这一层按车型 ID 去重汇总，不用政策条数代替。
 * 浏览器里挂成 window.BIMetrics，Node 里用 require 加载（核验脚本用）。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BIMetrics = api;
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var SCENES = ["new", "repurchase", "referral", "finance", "tradein", "points"];
  var FORMS = ["cash", "tradein", "finance", "equip", "service", "points"];
  var DEAL = ["new", "finance", "tradein"], RETAIN = ["repurchase", "referral", "points"];
  var SEGMENTS = ["新能源", "合资", "豪华", "自主"];
  var SCENE_NAME = { new: "新购权益", repurchase: "再购权益", referral: "好友推荐", finance: "金融方案", tradein: "置换补贴", points: "会员积分" };
  var FORM_NAME = { cash: "现金折扣", tradein: "置换补贴", finance: "金融让利", equip: "配置赠送", service: "用车服务", points: "积分" };

  function keys(o) { return Object.keys(o); }
  function has(o, k) { return !!o[k]; }
  function some(o, list) { return list.some(function (k) { return !!o[k]; }); }
  function rate(a, b) { return b ? a / b : null; }
  function pct(a, b) { var r = rate(a, b); return r == null ? "—" : Math.round(r * 1000) / 10 + "%"; }
  function median(arr) {              /* 中位数：偶数个取中间两个的平均 */
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; }), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function blank() { return { off: {}, any: {}, dl: {}, offForm: {}, dlForm: {}, other: 0 }; }

  /* ---------- 第一步：给每款车打标 ---------- */
  function prepare(db) {
    var brand = {}, veh = {}, pol = {}, polVeh = {}, flags = {}, vehOfBrand = {}, sceneName = {}, formName = {};
    (db.meta.scenes || []).forEach(function (s) { sceneName[s.id] = s.name; });
    (db.meta.forms || []).forEach(function (f) { formName[f.id] = f.name; });
    db.brands.forEach(function (b) { brand[b.id] = b; });
    db.vehicles.forEach(function (v) { veh[v.id] = v; flags[v.id] = blank(); (vehOfBrand[v.brand_id] = vehOfBrand[v.brand_id] || []).push(v.id); });
    db.policies.forEach(function (p) { pol[p.id] = p; });
    db.policy_vehicle.forEach(function (l) { (polVeh[l.policy_id] = polVeh[l.policy_id] || []).push(l.vehicle_id); });
    db.policies.forEach(function (p) {
      if (p.status !== "active") return;
      (polVeh[p.id] || []).forEach(function (id) {
        var f = flags[id], lv = p.source_level;
        if (!f) return;
        if (lv === "官方") { f.off[p.scene] = 1; f.any[p.scene] = 1; if (p.form !== "other") f.offForm[p.form] = 1; }
        else if (lv === "门店挂牌") { f.dl[p.scene] = 1; f.any[p.scene] = 1; f.dlForm[p.form] = 1; }
        else f.other = 1;                                   /* 媒体报道等其他来源：不算官方也不算门店挂牌 */
      });
    });
    Object.keys(flags).forEach(function (id) {
      var f = flags[id], off = keys(f.off).length > 0, dl = keys(f.dl).length > 0;
      /* 车型状态三种，互斥：有官方公示 / 只有门店挂牌 / 没查到（只有媒体报道等“其他”来源的另记一个记号，仍算没查到） */
      f.status = off ? "official" : dl ? "dealer" : "none";
      f.sceneCount = keys(f.off).length;
      f.formCount = keys(f.offForm).length;
      f.deal = some(f.off, DEAL);
      f.retain = some(f.off, RETAIN);
      f.dealAny = some(f.any, DEAL);
      f.retainAny = some(f.any, RETAIN);
      f.dlCash = has(f.dlForm, "cash");
    });
    return {
      db: db, brand: brand, veh: veh, pol: pol, polVeh: polVeh, flags: flags, vehOfBrand: vehOfBrand,
      sceneName: sceneName, formName: formName, snapshot_date: db.meta.snapshot_date
    };
  }

  /* ---------- 分析范围：{ segment: 板块名, brand: 品牌编号 }，不写就是全行业 ---------- */
  function scope(model, filter) {
    filter = filter || {};
    var seg = filter.segment || null, bid = filter.brand || null, ids = [], bids = [];
    if (bid) { (model.vehOfBrand[bid] || []).forEach(function (id) { ids.push(id); }); if (ids.length) bids.push(bid); }
    else Object.keys(model.vehOfBrand).forEach(function (b) {
      if (seg && model.brand[b].segment !== seg) return;
      bids.push(b);
      model.vehOfBrand[b].forEach(function (id) { ids.push(id); });
    });
    return { vehicles: ids, brandIds: bids, segment: seg, brand: bid };
  }
  function industryScope(model, filter) {              /* 相对指数用的行业基准：去掉板块这一层，其余筛选不变 */
    filter = filter || {};
    return scope(model, { brand: filter.brand || null });
  }

  /* ---------- 3.1 政策来源覆盖 ---------- */
  function coverage(model, sc) {
    var o = { vehicles: sc.vehicles.length, brands: sc.brandIds.length, official: 0, dealer_only: 0, other_only: 0, none: 0, dealer_any: 0, dealer_cash: 0 };
    sc.vehicles.forEach(function (id) {
      var f = model.flags[id], s = f.status;
      if (s === "official") o.official++;
      else if (s === "dealer") o.dealer_only++;
      else if (f.other) o.other_only++; else o.none++;
      if (keys(f.dl).length) o.dealer_any++;                 /* 有门店挂牌的车型（不管有没有官方公示） */
      if (f.dlCash) o.dealer_cash++;                          /* 门店挂牌里是现金让利的车型 */
    });
    o.none_total = o.none + o.other_only;            /* 没查到政策 = 什么都没有 + 只有“其他”来源 */
    o.visible = o.official + o.dealer_only;
    var n = o.vehicles;
    o.official_rate = rate(o.official, n);
    o.dealer_only_rate = rate(o.dealer_only, n);
    o.visible_rate = rate(o.visible, n);
    o.none_rate = rate(o.none_total, n);
    return o;
  }

  /* ---------- 3.2 六类场景覆盖率（分母 = 范围内全部车型） ---------- */
  function sceneStats(model, sc) {
    var n = sc.vehicles.length, nb = sc.brandIds.length;
    return SCENES.map(function (s) {
      var off = 0, any = 0, offBrands = {}, anyBrands = {};
      sc.vehicles.forEach(function (id) {
        var f = model.flags[id], b = model.veh[id].brand_id;
        if (has(f.off, s)) { off++; offBrands[b] = 1; }
        if (has(f.any, s)) { any++; anyBrands[b] = 1; }
      });
      var bo = keys(offBrands).length, ba = keys(anyBrands).length;
      return {
        id: s, name: model.sceneName[s] || SCENE_NAME[s], group: DEAL.indexOf(s) >= 0 ? "deal" : "retain",
        official: off, any: any, official_rate: rate(off, n), visible_rate: rate(any, n),
        brands: bo, brands_any: ba, brand_penetration: rate(bo, nb), brand_penetration_any: rate(ba, nb)
      };
    });
  }

  /* ---------- 3.3 六种形态覆盖率（分母 = 范围内有官方公示的车型；形态可以重叠） ---------- */
  function formStats(model, sc) {
    var cov = coverage(model, sc), n = cov.official, nb = sc.brandIds.length;
    return FORMS.map(function (k) {
      var n2 = 0, bs = {};
      sc.vehicles.forEach(function (id) {
        if (!has(model.flags[id].offForm, k)) return;
        n2++; bs[model.veh[id].brand_id] = 1;
      });
      var b = keys(bs).length;
      return { id: k, name: model.formName[k] || FORM_NAME[k], vehicles: n2, rate: rate(n2, n), brands: b, brand_penetration: rate(b, nb) };
    });
  }

  /* ---------- 即时成交（新购 ∪ 金融 ∪ 置换）与存量客户经营（再购 ∪ 推荐 ∪ 积分），按车型去重后的并集 ---------- */
  function groupStats(model, sc) {
    var n = sc.vehicles.length, o = {};
    [["deal", "deal", "dealAny"], ["retain", "retain", "retainAny"]].forEach(function (g) {
      var off = 0, any = 0, bs = {};
      sc.vehicles.forEach(function (id) { var f = model.flags[id]; if (f[g[1]]) { off++; bs[model.veh[id].brand_id] = 1; } if (f[g[2]]) any++; });
      o[g[0]] = { official: off, any: any, official_rate: rate(off, n), visible_rate: rate(any, n), brands: keys(bs).length };
    });
    o.both = 0; o.deal_only = o.retain_only = 0; o.neither = 0;
    sc.vehicles.forEach(function (id) { var f = model.flags[id]; if (f.deal && f.retain) o.both++; else if (f.deal) o.deal_only++; else if (f.retain) o.retain_only++; else o.neither++; });
    return o;
  }

  /* ---------- 3.7 策略组合丰富度：每款车官方覆盖了几个场景、几种形态 ---------- */
  function richnessOf(model, ids, onlyOfficial) {
    var s = [], f = [], dist = [0, 0, 0, 0, 0, 0, 0], distF = [0, 0, 0, 0, 0, 0, 0];
    ids.forEach(function (id) {
      var x = model.flags[id];
      if (onlyOfficial && x.status !== "official") return;
      s.push(x.sceneCount); f.push(x.formCount); dist[x.sceneCount]++; distF[x.formCount]++;
    });
    function mean(a) { return a.length ? a.reduce(function (p, q) { return p + q; }, 0) / a.length : null; }
    return { vehicles: s.length, scene_mean: mean(s), scene_median: median(s), form_mean: mean(f), form_median: median(f), scene_dist: dist, form_dist: distF };
  }

  /* ---------- 一批车型的全套指标（行业、板块、品牌都走这一个函数，保证口径一致） ---------- */
  function fullStats(model, filter) {
    var sc = scope(model, filter);
    return {
      scope: { segment: sc.segment, brand: sc.brand, name: sc.brand ? model.brand[sc.brand].name : sc.segment || "整体" },
      coverage: coverage(model, sc), scenes: sceneStats(model, sc), forms: formStats(model, sc), groups: groupStats(model, sc),
      richness: richnessOf(model, sc.vehicles, true)
    };
  }

  /* ---------- 3.4 行业相对指数：板块覆盖率 ÷ 行业覆盖率 × 100，行业 = 100 ---------- */
  function relative(seg, ind) { return seg == null || !ind ? null : seg / ind * 100; }
  function withIndex(list, base, keysArr) {          /* 给一组指标逐项加上相对行业的指数 */
    return list.map(function (x, i) {
      var o = {}; Object.keys(x).forEach(function (k) { o[k] = x[k]; });
      o.index = {};
      keysArr.forEach(function (k) { o.index[k] = relative(x[k], base[i] ? base[i][k] : null); });
      return o;
    });
  }

  /* ---------- 3.6 品牌贡献度：板块里某项政策的覆盖车型，各品牌占多少；去掉占比最大的品牌后是多少 ---------- */
  function contribution(model, opts) {
    var sc = scope(model, { segment: opts.segment || null }), dim = opts.dimension, key = opts.key, per = {}, total = 0;
    sc.vehicles.forEach(function (id) {
      var f = model.flags[id], hit = dim === "scene" ? has(f.off, key) : has(f.offForm, key);
      if (!hit) return;
      var b = model.veh[id].brand_id;
      per[b] = per[b] || { brand_id: b, name: model.brand[b].name, vehicles: 0, brand_vehicles: 0 };
      per[b].vehicles++; total++;
    });
    sc.vehicles.forEach(function (id) { var b = model.veh[id].brand_id; if (per[b]) per[b].brand_vehicles++; });
    var list = Object.keys(per).map(function (b) { per[b].share = rate(per[b].vehicles, total); return per[b]; }).sort(function (a, b) { return b.vehicles - a.vehicles; });
    var top = list[0] || null;
    return {
      total: total, brands: list.length, top: top, list: list,
      without_top: { total: total - (top ? top.vehicles : 0), brands: Math.max(0, list.length - 1) },
      top_share: top ? top.share : null
    };
  }

  /* ---------- 每个品牌的画像数据（全部由上面同一个 fullStats 算出） ---------- */
  function brandStats(model, filter) {
    var sc = scope(model, filter), out = [];
    sc.brandIds.forEach(function (bid) {
      var st = fullStats(model, { brand: bid }), b = model.brand[bid];
      st.brand_id = bid; st.name = b.name; st.segment = b.segment; st.faction = b.faction;
      st.monthly_sales = b.monthly_sales; st.sales_rank = b.sales_rank; st.source_status = b.source_status;
      out.push(st);
    });
    return out;
  }

  /* ---------- 3.8 政策组合关联度：两种权益是不是经常一起出现。场景看官方覆盖，形态看有官方公示的车 ---------- */
  function cooccurrence(model, filter) {
    var sc = scope(model, filter), out = [];
    function pairs(list, kind, officialOnly) {
      var ids = sc.vehicles.filter(function (id) { return !officialOnly || model.flags[id].status === "official"; }), n = ids.length;
      for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
        var a = 0, b = 0, both = 0;
        ids.forEach(function (id) {
          var f = model.flags[id], x = kind === "scene" ? has(f.off, list[i]) : has(f.offForm, list[i]), y = kind === "scene" ? has(f.off, list[j]) : has(f.offForm, list[j]);
          if (x) a++; if (y) b++; if (x && y) both++;
        });
        var union = a + b - both;
        out.push({
          kind: kind, a: list[i], b: list[j], n: n, count_a: a, count_b: b, both: both, union: union,
          joint_rate: rate(both, n), jaccard: rate(both, union), cond_a_given_b: rate(both, b), cond_b_given_a: rate(both, a),
          lift: a && b ? (both / n) / ((a / n) * (b / n)) : null
        });
      }
    }
    pairs(SCENES, "scene", false);
    pairs(FORMS, "form", true);
    return out;
  }

  /* ---------- 历史快照用的关键指标（每个数据日期存一份，用来比变化） ---------- */
  function snapshotMetrics(model) {
    var ind = fullStats(model, {}), segs = {};
    SEGMENTS.forEach(function (s) { segs[s] = fullStats(model, { segment: s }); });
    function pick(st) {
      return {
        vehicles: st.coverage.vehicles, official_rate: st.coverage.official_rate, visible_rate: st.coverage.visible_rate,
        deal_rate: st.groups.deal.official_rate, retain_rate: st.groups.retain.official_rate,
        scenes: st.scenes.map(function (x) { return x.official_rate; }), forms: st.forms.map(function (x) { return x.rate; })
      };
    }
    return { snapshot_date: model.snapshot_date, industry: pick(ind), segments: Object.keys(segs).reduce(function (o, s) { o[s] = pick(segs[s]); return o; }, {}) };
  }

  return {
    SCENES: SCENES, FORMS: FORMS, DEAL: DEAL, RETAIN: RETAIN, SEGMENTS: SEGMENTS, SCENE_NAME: SCENE_NAME, FORM_NAME: FORM_NAME,
    prepare: prepare, scope: scope, industryScope: industryScope, coverage: coverage, sceneStats: sceneStats, formStats: formStats,
    groupStats: groupStats, richnessOf: richnessOf, fullStats: fullStats, withIndex: withIndex, contribution: contribution,
    brandStats: brandStats, cooccurrence: cooccurrence, snapshotMetrics: snapshotMetrics, rate: rate, pct: pct, median: median
  };
}));

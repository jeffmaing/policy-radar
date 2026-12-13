/* 数据质量检查：按规格书 11.1 的清单逐项查 bi/data/db.json，每项给出数量和可点开看的具体记录。
 * 浏览器里挂成 window.BIQuality，Node 里用 require 加载。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BIQuality = api;
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function todayIso() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function days(a, b) { return Math.round((Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00")) / 86400000); }

  /* db：几张表；model：BIMetrics.prepare 的结果；today：按哪一天算“过期”（不写就是今天）；limit：每项最多留几条记录 */
  function run(db, model, today, limit) {
    today = today || todayIso();
    limit = limit || 50;
    var checks = [];
    function add(id, name, level, items, note) {
      var n = items.length;
      checks.push({ id: id, name: name, level: level, count: n, items: items.slice(0, limit), note: note || "", as_of: today });
      return items;
    }
    function hasAmt(p, typed) { return (p.amounts || []).some(function (a) { return typed ? a.amount_type && a.amount_type !== "无法确定" : true; }); }
    var active = db.policies.filter(function (p) { return p.status === "active"; });
    var vehIds = {};
    db.vehicles.forEach(function (v) { vehIds[v.id] = 1; });

    /* Q01 品牌归属缺失 */
    add("Q01", "品牌归属缺失", "警告", db.vehicles.filter(function (v) { return !model.brand[v.brand_id] || !model.brand[v.brand_id].segment; }).map(function (v) {
      return { id: v.id, text: v.brand_id + " / " + v.name };
    }).concat(db.brands.filter(function (b) { return !b.segment; }).map(function (b) { return { id: b.id, text: b.name }; })));

    /* Q02 车型名称不统一：同一品牌里有同名车型；另有简称、官网叫法和汽车之家不一样的，记一笔供人核对 */
    var seenName = {}, dup = [];
    db.vehicles.forEach(function (v) {
      var k = v.brand_id + "|" + v.name;
      if (seenName[k]) dup.push({ id: v.id, text: (model.brand[v.brand_id] || {}).name + " " + v.name + "（和 " + seenName[k] + " 同名）" });
      else seenName[k] = v.id;
    });
    add("Q02", "车型名称不统一（同一品牌下同名）", "警告", dup, "另有 " + db.vehicles.filter(function (v) { return v.raw_name && v.raw_name !== v.name; }).length + " 款车的展示名和原始名不一样（官网叫法 / 简称），已作为别名保留");

    /* Q03 政策关联车型数与车型名称不一致 */
    add("Q03", "政策关联车型数与车型名称数不一致", "警告", active.filter(function (p) {
      var ids = model.polVeh[p.id] || [], names = {};
      ids.forEach(function (id) { if (model.veh[id]) names[model.veh[id].name] = 1; });
      return ids.length !== Object.keys(names).length;
    }).map(function (p) { return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title }; }));

    /* Q04 政策有效期缺失 */
    var noWhen = active.filter(function (p) { return !p.validity_text; });
    add("Q04", "政策有效期缺失", "提示", noWhen.map(function (p) { return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "（" + p.source_level + "）" }; }),
      "官方 " + noWhen.filter(function (p) { return p.source_level === "官方"; }).length + " 条、门店挂牌 " + noWhen.filter(function (p) { return p.source_level === "门店挂牌"; }).length + " 条；官网写“现行”“随订单赠送”而没写日期的都在这里");

    /* Q05 政策过期、30 天内到期 */
    var expired = active.filter(function (p) { return p.end_date && days(today, p.end_date) < 0; });
    add("Q05a", "状态是现行、但结束日已经过了", "警告", expired.map(function (p) { return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "（" + p.end_date + "）" }; }));
    var soon = active.filter(function (p) { return p.end_date && days(today, p.end_date) >= 0 && days(today, p.end_date) <= 30; });
    add("Q05b", "30 天内到期", "提示", soon.map(function (p) { return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "（" + p.end_date + "）" }; }),
      "按 " + today + " 算；到期后要重新采集，不然会留在库里被当成现行");

    /* Q06 来源等级不明确 */
    add("Q06", "来源等级不明确", "警告", active.filter(function (p) { return p.source_level === "其他" || !p.sources.length || !p.source_type; }).map(function (p) {
      return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "（" + (p.source_type || "没有出处") + "）" };
    }), "只有媒体报道、没有官方或门店出处的，算“其他 / 待核验”，不能当官方原文用");

    /* Q07 权益形态为其他 */
    add("Q07", "权益形态归不进六种形态", "提示", active.filter(function (p) { return p.form === "other"; }).map(function (p) {
      return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "：" + String(p.content).slice(0, 40) };
    }), "按关键词规则归不了类的，不进形态统计");

    /* Q08 金额提取 */
    var offAct = active.filter(function (p) { return p.source_level === "官方"; });
    var moneyScenes = offAct.filter(function (p) { return p.form === "cash" || p.form === "tradein" || p.scene === "referral" || p.scene === "repurchase"; });
    add("Q08", "现金类、推荐、再购的官方权益里，没认出带类型的金额或积分", "提示", moneyScenes.filter(function (p) { return !hasAmt(p, true); }).map(function (p) {
      return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title + "：" + String(p.content).slice(0, 40) };
    }), "现行官方权益 " + offAct.length + " 条里 " + offAct.filter(function (p) { return hasAmt(p, false); }).length + " 条认出了数，" + offAct.filter(function (p) { return hasAmt(p, true); }).length + " 条的类型明确；类型是“无法确定”的按没认出算");

    /* Q09 车型关联重复 */
    var seenLink = {};
    add("Q09", "同一政策重复关联同一车型", "警告", db.policy_vehicle.filter(function (l) { var k = l.policy_id + "|" + l.vehicle_id, dup2 = seenLink[k]; seenLink[k] = 1; return !!dup2; }).map(function (l) { return { id: l.policy_id, text: l.policy_id + " → " + l.vehicle_id }; }));

    /* Q10 车型无法识别、政策没有挂任何车型 */
    add("Q10a", "政策关联到了不存在的车型", "警告", db.policy_vehicle.filter(function (l) { return !vehIds[l.vehicle_id]; }).map(function (l) { return { id: l.policy_id, text: l.policy_id + " → " + l.vehicle_id }; }));
    add("Q10b", "现行政策没有关联任何车型", "警告", active.filter(function (p) { return !(model.polVeh[p.id] || []).length; }).map(function (p) { return { id: p.id, text: (model.brand[p.brand_id] || {}).name + " · " + p.title }; }));

    /* Q11 同一政策重复记录 */
    var byText = {}, dupRec = [];
    active.forEach(function (p) {
      var k = [p.brand_id, p.scene, p.title, p.content, p.validity_text].join("|");
      if (byText[k]) dupRec.push({ id: p.id, text: p.title }); else byText[k] = p.id;
    });
    add("Q11a", "同一政策重复记录（同品牌、场景、标题、内容、有效期都一样）", "警告", dupRec, "建库时按这五项合并，同一句话的不同出处并成一条、出处都保留");
    var cross = {};
    active.forEach(function (p) { var k = [p.scene, p.title, p.content, p.validity_text].join("|"); (cross[k] = cross[k] || []).push(p); });
    add("Q11b", "不同品牌写着完全相同的一条政策", "提示", Object.keys(cross).filter(function (k) {
      var bs = {}; cross[k].forEach(function (p) { bs[p.brand_id] = 1; });
      return Object.keys(bs).length > 1;
    }).map(function (k) { return { id: cross[k][0].id, text: cross[k].map(function (p) { return model.brand[p.brand_id].name; }).join("、") + " · " + cross[k][0].title }; }));
    var ver = {};
    active.forEach(function (p) { var k = [p.brand_id, p.scene, p.title, p.content].join("|"); (ver[k] = ver[k] || []).push(p); });
    add("Q11c", "内容相同、有效期不同的几个版本", "提示", Object.keys(ver).filter(function (k) { return ver[k].length > 1; }).map(function (k) {
      return { id: ver[k][0].id, text: model.brand[ver[k][0].brand_id].name + " · " + ver[k][0].title + "（" + ver[k].length + " 个版本）" };
    }), "算不同的政策，不改写、不合并");

    /* Q12 车型层面：没有官方公示的车型 */
    var noOfficial = db.vehicles.filter(function (v) { return model.flags[v.id].status !== "official"; });
    var byBrand = {};
    noOfficial.forEach(function (v) { byBrand[v.brand_id] = (byBrand[v.brand_id] || 0) + 1; });
    add("Q12", "没有官方公示政策的车型", "提示", Object.keys(byBrand).sort(function (a, b) { return byBrand[b] - byBrand[a]; }).map(function (b) {
      return { id: b, text: model.brand[b].name + "：" + byBrand[b] + " / " + model.vehOfBrand[b].length + " 款" };
    }), "“没查到”不等于“品牌没给”：再购、推荐、积分很多品牌只在 App 里发");

    return { snapshot_date: db.meta.snapshot_date, as_of: today, checks: checks };
  }

  return { run: run };
}));

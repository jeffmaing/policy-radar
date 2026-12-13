/* 金额解析：从权益标题和内容里认出写明白的数，每个数带类型。
 * 只认紧挨着单位的数（元、万、积分、期、%、年、万公里、度、折）；类型看它前后几个字，分不清的记“无法确定”。
 * 只做识别，不做加总——选装标价、现金减免、积分面值不能相加，所以这里不产生“优惠总价值”。 */
"use strict";

function toNum(s) { return parseFloat(String(s).replace(/,/g, "")); }

/* 定类型的五组字眼。离这个数最近的一个字眼属于哪一组，这个数就是哪种钱 */
var VOUCHER = "抵扣券", CASH = "实际现金优惠", SUBSIDY = "补贴金额", CLAIM = "厂家宣传价值", FIN = "金融名义优惠";
var CASH_WORDS = ["现金", "减免", "红包", "立减", "直减", "直降", "让利", "抵扣", "抵用", "抵现", "折让", "礼金", "基金", "优惠"];
var VOUCHER_WORDS = ["抵扣券", "购车券", "优惠券", "代金券", "维保券", "选装基金", "抵扣权益"];
var NEAR = [
  [VOUCHER, VOUCHER_WORDS],
  [CLAIM, ["价值", "礼包", "大礼"]],
  [SUBSIDY, ["置换", "补贴"]],
  [CASH, CASH_WORDS],
  [FIN, ["免息", "贴息", "0 息", "0息", "零息", "利息"]]
];
/* 紧挨着的 14 个字里没有字眼时，再往后 10 个字、往前 30 个字里找。“价值”只在紧挨着时才算 */
var AROUND = [
  [VOUCHER, VOUCHER_WORDS],
  [CLAIM, ["礼包", "大礼"]],
  [SUBSIDY, ["置换", "国家补贴", "以旧换新", "报废", "补贴"]],
  [CASH, CASH_WORDS],
  [FIN, ["免息", "贴息", "利息"]]
];
/* 不带“元”的“N 万”：只认这三组，贴息、贷款额度、尾款这类以万计的数多半不是优惠 */
var NEAR_WAN = [
  [CLAIM, ["礼包", "大礼"]],
  [SUBSIDY, ["置换", "补贴"]],
  [CASH, CASH_WORDS]
];
var OPTION = /选装|车漆|车色|套装|内饰|外观|轮毂|升级|冰箱|冷暖箱|零重力|座椅|氛围灯|卡钳/;

/* 离这个数最近的字眼属于哪一组。before 是数前面的字，after 是数后面的字；
 * 字眼和数之间隔着几个字就是几，一样近时取前面的。一个都没有返回 null */
function nearest(before, after, groups) {
  var best = null, bd = Infinity;
  groups.forEach(function (g) {
    g[1].forEach(function (kw) {
      var i = before.lastIndexOf(kw), d = i >= 0 ? before.length - (i + kw.length) : Infinity;
      var j = after.indexOf(kw);
      if (j >= 0 && j < d) d = j;
      if (d < bd) { bd = d; best = g[0]; }
    });
  });
  return best;
}

/* 一个数是什么性质的钱：pre 是它前面 14 个字，far 是前面 30 个字，post 是后面 10 个字。
 * 先排除不是优惠的（价格、客户自己付的钱、贷款本金），再找离它最近的字眼。
 * bare = 这个数后面只写了“万”、没写“元”——只有前面紧挨着让利、补贴这类字眼才算钱。 */
function moneyType(pre, far, post, a, bare) {
  /* 数后面先去掉空格和括号、逗号，再看它接的是什么 */
  var next = post.replace(/^[\s）)（(、，,。；;]+/, ""), ctx = pre + "｜" + post, near, groups = bare ? NEAR_WAN : NEAR;
  var title = String(a.title || "");
  if (/^[^：:]{0,8}价(?:$|[：:])/.test(title)) return null;                                                             // 标题就是“限时价”“焕新价”的，整条都是价格
  if (/价[格]?[：:]?\s*[￥¥]?\s*$/.test(pre) || /售价|指导价|定价|一口价|权益价|先享价|入手价|标价|选配价/.test(pre) || /享价(?!值)/.test(pre)) return null;   // 这是一个价格，不是优惠金额（“享价值 3,000 元”不是价格）
  if (/(车价|指导价|售价|定价)\s*[\d.,]+\s*万?\s*[-–~至]\s*$/.test(far)) return null;                                 // “车价 24.88-26.38 万元”这样的价格区间
  if (/后\s*$/.test(pre)) return null;                                                                                  // “优惠后 13.5 万元”是价格
  if (/限时\s*$/.test(pre) && /^(?:价值|原价)/.test(next)) return null;                                                // “限时 9,000 元（价值 25,000 元）”是折后价
  if (/^贷/.test(next.replace(/\s/g, "")) || /^享/.test(next) || /^购(?!车|置)/.test(next)) return null;              // “1 元贷”“1,499 元购…”“3,999 元享…”是客户付的钱
  if (/(付费|支付|付款|支出|花费|日供|月供|月付|交|付|缴纳|预付|另加|加装|加价)\s*$/.test(pre)) return null;                           // “交 2000 元抵扣 …”“选装另加 500 元”是客户付的钱
  if (/(日供|月供|月付)(?:\s*(?:低至|至低|至高|最低|最高|仅|只需|仅需))?\s*$/.test(pre)) return null;                        // “日供低至 55 元”是客户付的钱
  var tradein = a.scene === "tradein" || a.form === "tradein";                                                        // 置换补贴场景里的现金减免，就是置换补贴的钱
  if (/^\s*尾款\s*(?:立减|减免|抵扣|抵)/.test(post) || /尾款\s*(?:立减|减免|抵扣|抵)\s*[：:]*\s*$/.test(pre)) return tradein ? SUBSIDY : CASH;
  if (/^\s*\d{1,3}\s*期\s*(?:0|零|免)\s*息/.test(post) || /^\s*\d{1,3}\s*年\s*(?:0|零)\s*息/.test(post) || /^\s*(?:0|零)\s*息/.test(post) || /^\s*，?\s*贷款/.test(post)) return null;   // “7 万元 0 息贷款”“8 万元 36 期 0 息”是贷款本金
  if (/贷款|贷额|限额|额度|定额|尾款/.test(pre) && /息|期|年|贷/.test(next)) return null;                            // “贷款限额 2–12 万元，24 期”是贷款额度
  if (/定金|订金|意向金/.test(pre) && /尾款/.test(next)) return null;                                                // “5,000 元定金抵 10,000 元购车尾款”是定金放大
  if (bare && (/息|贷|尾款|首付|额度|限额|定额|月供|日供|年供|车价|售价/.test(pre) || /电池租用|BaaS|车电分离/.test(String(a.title || "")))) return null;   // 以万计的贴息额度、贷款额、尾款，和“电池租用：总价立减 10.8 万”的车电分离价差，都不是优惠
  near = nearest(pre, bare ? "" : post, groups);
  if (near === CASH && a.form === "equip" && OPTION.test(ctx)) near = "选装标价";                                    // 配置赠送里的立减、优惠，是选装件的价格或差价
  if (near === CASH && tradein) return SUBSIDY;
  if (near) return near;
  if (bare) return null;
  if (/^\s*起/.test(post)) return null;                                                                                 // “22.49 万元起”是起售价
  if (OPTION.test(ctx) && a.form === "equip") return "选装标价";
  if ((near = nearest(far, post, AROUND))) return near === CASH && tradein ? SUBSIDY : near;
  if (tradein) return SUBSIDY;
  if (/首付|贷款|贷额|限额|月供|定金|订金|押金|费用|保费|尾款/.test(ctx)) return null;                                   // 贷款本金、费用、尾款，不是厂家让利
  if (/补贴/.test(String(a.title || ""))) return SUBSIDY;                                                             // 正文没写清，但标题就是“购车补贴”
  return "无法确定";
}

/* a = { title, content, scene, form }。返回按原文位置排好的数组，每项：kind 数的种类、value 数值、unit 单位、amount_type 类型（只对“元”“万”“积分”有）、text 原文片段 */
function parseAmounts(a) {
  var title = String(a.title || ""), content = String(a.content || ""), text = title + "：" + content, out = [];
  function around(off, len) { return { pre: text.slice(Math.max(0, off - 14), off), post: text.slice(off + len, off + len + 10) }; }
  function add(kind, value, unit, type, off, len) {
    out.push({ kind: kind, value: value, unit: unit, amount_type: type === undefined ? null : type, at: off, text: text.slice(Math.max(0, off - 8), off + len + 6) });
  }
  var re;
  /* 元 */
  re = /(\d[\d,]*(?:\.\d+)?)\s*(万)?\s*元/g;
  text.replace(re, function (w, n, wan, off) {
    var c = around(off, w.length), t = moneyType(c.pre, text.slice(Math.max(0, off - 30), off), c.post, a, false);
    add("金额", wan ? Math.round(toNum(n) * 10000) : toNum(n), "元", t, off, w.length);
    return w;
  });
  /* 万（不带“元”）：门店挂牌常写“让利 至高 2.3 万” */
  re = /(\d(?:[\d,]*\d)?(?:\.\d+)?)\s*万(?!\s*(?:元|公里|辆|吨|年|人|次|台|套|份|小时|像素|积分|里程))/g;
  text.replace(re, function (w, n, off) {
    var c = around(off, w.length), t = moneyType(c.pre, text.slice(Math.max(0, off - 30), off), c.post, a, true);
    add("金额", Math.round(toNum(n) * 10000), "元", t, off, w.length);
    return w;
  });
  /* 积分 */
  re = /(\d[\d,]*(?:\.\d+)?)\s*(万)?\s*积分/g;
  text.replace(re, function (w, n, wan, off) { add("积分", wan ? Math.round(toNum(n) * 10000) : toNum(n), "积分", "积分面值", off, w.length); return w; });
  /* 贷款期限 */
  re = /(\d{1,3})\s*期(?![望间])/g;
  text.replace(re, function (w, n, off) { add("贷款期限", toNum(n), "期", null, off, w.length); return w; });
  /* 免息期限 */
  re = /(\d{1,3})\s*(年|期)\s*(?:0|零|免)\s*息|(\d{1,3})\s*年免息/g;
  text.replace(re, function (w, n, unit, n2, off) { add("免息期限", toNum(n || n2), unit || "年", null, off, w.length); return w; });
  /* 首付比例 */
  re = /首付\s*(\d{1,3}(?:\.\d+)?)\s*%|(?:0|零)\s*首付|首付\s*0\s*(?:%|元)/g;
  text.replace(re, function (w, pct, off) { add("首付比例", pct == null ? 0 : toNum(pct), "%", null, off, w.length); return w; });
  /* 利率、费率 */
  re = /(年利率|年化利率|年化|年费率|费率|利率)\s*(\d+(?:\.\d+)?)\s*%/g;
  text.replace(re, function (w, name, v, off) { add("利率", toNum(v), "%", null, off, w.length); return w; });
  /* 月供 */
  re = /月供\s*(\d[\d,]*(?:\.\d+)?)\s*元/g;
  text.replace(re, function (w, v, off) { add("月供", toNum(v), "元", null, off, w.length); return w; });
  /* 服务期限 */
  re = /终身|永久/g;
  text.replace(re, function (w, off) { if (out.filter(function (x) { return x.kind === "服务期限" && x.unit === "终身"; }).length) return w; add("服务期限", null, "终身", null, off, w.length); return w; });
  re = /(\d{1,2})\s*年(?![利率化龄式款金限])/g;
  text.replace(re, function (w, n, off) {
    var c = around(off, w.length), ctx = c.pre + "｜" + c.post;
    if (/息|贷|利率|费率|月供|月付|款/.test(ctx)) return w;                                                  // “2 年 0 息”是金融期限，不是服务期限
    if (/质保|保修|保养|流量|救援|权益|无忧|包修|服务|电卡|免费|有效期|保障|安全|兜底|延保|维保|车机|娱乐/.test(ctx)) add("服务期限", toNum(n), "年", null, off, w.length);
    return w;
  });
  /* 保修里程、充电电量、折扣 */
  re = /(\d+(?:\.\d+)?)\s*万公里/g;
  text.replace(re, function (w, n, off) { add("保修里程", toNum(n), "万公里", null, off, w.length); return w; });
  re = /(\d[\d,]*(?:\.\d+)?)\s*度/g;
  text.replace(re, function (w, n, off) { var c = around(off, w.length); if (/电|充电|度电/.test(c.pre + c.post)) add("充电电量", toNum(n), "度", null, off, w.length); return w; });
  re = /(\d(?:\.\d)?)\s*折/g;
  text.replace(re, function (w, n, off) { add("折扣", toNum(n), "折", null, off, w.length); return w; });
  return out.sort(function (x, y) { return x.at - y.at; });
}

module.exports = { parseAmounts: parseAmounts, moneyType: moneyType };

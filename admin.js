/* 政策录入后台：贴文字 → 识别品牌/车型/类别/有效期 → 逐条核对 → 写入本浏览器（站点同源的“人工填写”）或导出 JSON。
 * 识别的车型、品牌、类别枚举都来自站点自己的数据（policy-data.js / brands.js / autohome-lineups.json），保证写进去的 target 都对得上。
 * 只在浏览器里跑，不联网。 */
(function () {
  "use strict";
  var D = window.POLICY_DATA;
  var MANUAL_KEY = "pr-manual-v1";

  /* ---------- 车型全集：和站点同一个编号体系 ----------
   * lineups.js 已经把 7 个自建品牌的官方车型建进 D.models（编号如 nio-es8）；
   * autohome-lineups.json 只补 pending 品牌的 ah- 车系（main.js buildExtra 的同款逻辑）。别拿汽车之家车系号往自建品牌上挂，站点认不出来。 */
  var MODELS = (D.models || []).filter(function (m) { return m && m.id && m.brand; });
  var BY_BRAND = {};                                 // brand id → [model…]
  MODELS.forEach(function (m) { (BY_BRAND[m.brand] = BY_BRAND[m.brand] || []).push(m); });
  fetch("data/autohome-lineups.json").then(function (r) { return r.json(); }).then(function (j) {
    var seen = {};
    MODELS.forEach(function (m) { seen[m.id] = 1; });
    (j.brands || []).forEach(function (x) {
      var b = null;
      D.brands.forEach(function (o) { if (o.ah === x.id) b = o; });
      if (!b || !b.pending) return;
      (x.fcts || []).forEach(function (f) {
        (f.series || []).forEach(function (s) {
          var id = "ah-" + s.id;
          if (seen[id]) return;
          seen[id] = 1;
          var m = { id: id, name: s.name, brand: b.id };
          MODELS.push(m);
          (BY_BRAND[b.id] = BY_BRAND[b.id] || []).push(m);
        });
      });
    });
    render();
  }).catch(function () { toast("车型清单没读到（autohome-lineups.json），先只用品牌识别。"); });

  /* 品牌别名（名称之外的说法）。命中后取别名最长的一个，避免“一汽奥迪”被“奥迪”抢走 */
  var ALIAS = {
    bmw: ["宝马", "BMW", "MINI"], benz: ["奔驰"], audi: ["奥迪", "一汽奥迪"], "audi-audi": ["奥迪AUDI"],
    tesla: ["特斯拉", "T Model", "Tesla"], nio: ["蔚来"], xpeng: ["小鹏"], li: ["理想"],
    volvo: ["沃尔沃"], aito: ["问界", "AITO"], luxeed: ["智界"], stelato: ["享界"], shangjie: ["尚界"], zunjie: ["尊界"],
    ledao: ["乐道"], firefly: ["萤火虫", "firefly"], onvo: ["乐道"], leapmotor: ["零跑"], avatr: ["阿维塔"],
    zeekr: ["极氪"], lynk: ["领克"], galaxy: ["吉利银河", "银河"], byd: ["比亚迪"], denza: ["腾势"], fcb: ["方程豹"],
    xiaomi: ["小米"], tank: ["坦克"], haval: ["哈弗"], ora: ["欧拉"], gwm: ["长城"], buick: ["别克"],
    vw: ["大众"], honda: ["本田"], toyota: ["丰田"], nissan: ["日产"], ford: ["福特"], hyundai: ["现代"], kia: ["起亚"],
    mazda: ["马自达"], cadillac: ["凯迪拉克"], porsche: ["保时捷"], landrover: ["路虎"], lexus: ["雷克萨斯"],
    smart: ["smart"], icar: ["iCAR"], lantu: ["岚图"], hongqi: ["红旗"], aion: ["埃安"], trumpchi: ["传祺"],
    deepal: ["深蓝"], qiyuan: ["启源"], mg: ["MG"], roewe: ["荣威"], wuling: ["五菱"], im: ["智己"], chery: ["奇瑞"],
    jetour: ["捷途"], qq: ["QQ"], fulwin: ["风云"]
  };

  /* 类别关键词：按顺序命中第一个 */
  var TYPE_RULES = [
    ["referral", /推荐人|被推荐人|受邀人|被引荐人|引荐人|老带新|推荐购车|邀请购车|引荐|推荐官|好友推荐|推荐好友/],
    ["repurchase", /增购|复购|换购|再购|增换购|老车主(?!.*置换)/],
    ["tradein", /置换/],
    ["finance", /免息|利率|首付|贷款|月供|金融|贴息|融资租赁/],
    ["points", /积分|蔚来值|购车分/]
  ];
  var DEF_TITLE = { referral: "推荐购车奖励", repurchase: "增购/复购礼遇", tradein: "置换补贴", finance: "金融方案", points: "积分权益", new: "购车权益" };

  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, ""); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function matchBrand(text) {
    var t = norm(text), hit = null;
    Object.keys(ALIAS).forEach(function (bid) {
      var b = null;
      D.brands.forEach(function (x) { if (x.id === bid) b = x; });
      if (!b) return;
      (ALIAS[bid] || []).concat([b.name]).forEach(function (a) {
        if (!a) return;
        if (t.indexOf(norm(a)) >= 0 && (!hit || norm(a).length > norm(hit.a).length)) hit = { id: bid, a: a };
      });
    });
    return hit;
  }
  var lastTok = "";                                  // matchModel 尾词命中的那个词（contextOnly 里要从行里删掉）
  function matchModel(text, bid) {
    var t = norm(text), hit = null;
    lastTok = "";
    var pool = bid && BY_BRAND[bid] ? BY_BRAND[bid] : MODELS;
    pool.forEach(function (m) {
      var n = norm(m.name);
      if (n.length >= 2 && t.indexOf(n) >= 0 && (!hit || n.length > norm(hit.name).length)) hit = m;
    });
    if (hit) return hit;
    /* 站点里的车型名常带后缀（“ES8 六/七座版”）：拿头一段的词（ES8、G7）去凑，凑上多个取名字最短的。
     * 品牌名本身（奥迪、BMW）不算——不然“奥迪 A6L”会凑到“全新奥迪Q5L”。 */
    var banned = [];
    D.brands.forEach(function (b) { if (b.id === bid) { banned.push(norm(b.name)); (ALIAS[bid] || []).forEach(function (a) { banned.push(norm(a)); }); } });
    var head = text.split(/[｜:：]/)[0];               // 用原文分词（不去空格），“蔚来 ES8”才能拆出 ES8
    var toks = head.split(/[^A-Za-z0-9\u4e00-\u9fff]+/).filter(function (w) {
      return w.length >= 2 && !/^(?:20\d{2}|Q[1-4]|[0-9.]+)$/.test(w) && banned.indexOf(w) < 0 && banned.indexOf(norm(w)) < 0;
    });
    pool.forEach(function (m) {
      var n = norm(m.name);
      toks.forEach(function (w) {
        if (n.indexOf(w) >= 0) {
          if (!hit || n.length < norm(hit.name).length) { hit = m; lastTok = w; }
        }
      });
    });
    return hit;
  }
  function detectType(text) {
    for (var i = 0; i < TYPE_RULES.length; i++) if (TYPE_RULES[i][1].test(text)) return TYPE_RULES[i][0];
    return "new";
  }
  function detectWhen(text) {
    var m = text.match(/(?:截至|至|到)\s*(20\d{2}(?:\s*[年.\-/]\s*\d{1,2})?)\s*(年底|年底前|月底)?/);
    if (m) {
      var end = m[1].replace(/[年./-]/g, function (c) { return c === "年" ? "-" : "."; }).replace(/\.$/, "").replace(/-/g, ".");
      if (m[2] && /年底/.test(m[2]) && !/[.-]/.test(end)) end += ".12.31";   // 只写了年份的，年底补全到 12-31
      return "至 " + end.replace(/\./g, "-");
    }
    m = text.match(/(20\d{2}\s*[年.]\s*\d{1,2}\s*月?\s*\d{0,2}\s*日?)\s*(?:起|开始)/);
    if (m) return m[1].replace(/[年./]/g, function (c) { return c === "年" ? "-" : "."; }).replace(/\.+$/, "") + " 起";
    return "";
  }
  function detectStatus(text) { return /取消|停止|下线|已结束|不再/.test(text) ? "ended" : "active"; }
  /* 这一行是不是只写了品牌、车型和上市时间（后面没有任何政策内容）：是的话只拿来定上下文，不成条 */
  function contextOnly(line, brandAlias, modelName, modelTok) {
    var rest = norm(line);
    [brandAlias, modelName, modelTok].forEach(function (a) { if (a) rest = rest.split(norm(a)).join(""); });
    rest = rest.replace(/（[^）]*）|\([^)]*\)/g, "").replace(/20\d{2}\s*年?(\.\d{1,2})?|Q[1-4]|[上市首发自]/g, "");
    if (!rest) return true;
    return /^[A-Za-z\u4e00-\u9fff]{0,6}\d{1,4}$/.test(rest);   // 剩下“新世代iX3”“GLC300”这种纯车型号的，也只是头行
  }

  /* ---------- 解析 ---------- */
  var rows = [];
  function parse(text) {
    var out = [], cur = null;                          // cur：上一个认出品牌的行，后面没写品牌的行归它
    text.split(/\n+/).forEach(function (raw) {
      var line = raw.replace(/^\s*[\-•·*\d]+[).、]?\s*/, "").trim();
      if (!line || /积分汇率|政策连续性|信源|^\*?\s*注[:：]/.test(line)) return;
      var content = line, srcHint = "";
      var cols = line.split(/\t|\s*\|\s*/).filter(function (c) { return c && c.trim(); });
      if (cols.length >= 3) {                          // 表格行：列 0 品牌/车型，列 1 内容，最后单独的 A/B 列是信源
        content = cols[1].trim();
        cols.slice(2).forEach(function (c) {
          var cc = c.replace(/\s/g, "");
          if (/^(?:A\+B|B\+A|A|B)$/.test(cc)) srcHint = cc;
        });
      }
      var brand = matchBrand(line.split(/[｜:：]/)[0].slice(0, 20));   // 品牌写在行首：只看冒号前的一段，别把行中“乐道/萤火虫车主”这类别家提法当品牌
      var alias = brand ? brand.a : '';
      var model = null;
      if (brand) model = matchModel(line, brand.id);
      if (!brand && cur) { brand = cur.brand; alias = cur.alias || alias; model = matchModel(line, brand.id) || cur.model; }
      if (model) brand = { id: model.brand, a: alias };
      if (!brand) {
        if (/(快讯|速览|简报|周报|汇总|纪要|研究)/.test(line)) return;   // 标题、小节名：不成条
        out.push(mkRow(null, null, content, srcHint, line));            // 认不出品牌的：标红让人工选
        return;
      }
      if (contextOnly(line, alias, model ? model.name : '', model ? lastTok : '')) { cur = { brand: brand, model: model, alias: alias }; return; }
      cur = { brand: brand, model: model, alias: alias };
      var t = detectType(content);
      out.push(mkRow(brand.id, model ? model.id : '', content, srcHint, line, t));
    });
    return out;
  }
  function mkRow(bid, mid, content, srcHint, rawLine, typeGuess) {
    var t = typeGuess || detectType(content);
    var title = content.match(/[「「]([^」」]{2,12})[」」]/);
    return {
      scope: mid ? "model" : "brand",
      target: mid || bid || "",
      brand: bid || "",
      type: t,
      title: title ? title[1] : DEF_TITLE[t],
      value: content.trim(),
      when: detectWhen(content),
      status: detectStatus(content),
      sourceKind: srcHint && srcHint.indexOf("A") >= 0 && srcHint.indexOf("B") < 0 ? "官网或通函" : (srcHint ? "门店确认" : "门店确认"),
      note: ""
    };
  }

  /* ---------- 渲染 ---------- */
  function opt(list, sel) {
    return list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === sel ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("");
  }
  function modelOptions(bid, sel) {
    var list = [["", "品牌通用（整品牌）"]].concat((BY_BRAND[bid] || []).map(function (m) { return [m.id, m.name]; }));
    if (sel && list.every(function (x) { return x[0] !== sel; })) list.push([sel, sel]);
    return opt(list, sel);
  }
  function render() {
    var host = document.getElementById("rows");
    var typeOpts = Object.keys(D.types).map(function (k) { return [k, D.types[k]]; });
    var statusOpts = Object.keys(D.status).map(function (k) { return [k, D.status[k]]; });
    var kindOpts = Object.keys(D.manualKinds).map(function (k) { return [k, k]; });
    var brandOpts = [["", "— 选择品牌 —"]].concat(D.brands.map(function (b) { return [b.id, b.name]; }));
    host.innerHTML = rows.map(function (r, i) {
      var bname = "";
      D.brands.forEach(function (b) { if (b.id === r.brand) bname = b.name; });
      var isModel = r.scope === "model";
      var target = isModel ? ((BY_BRAND[r.brand] || []).filter(function (m) { return m.id === r.target; })[0] || { name: r.target }).name : "品牌通用";
      return '<div class="entry' + (r.brand ? "" : " bad") + '" data-i="' + i + '">' +
        '<div class="grid">' +
        '<label>品牌<select data-f="brand">' + opt(brandOpts, r.brand) + "</select></label>" +
        '<label>车型 / 归属<select data-f="target">' + modelOptions(r.brand, isModel ? r.target : "") + "</select></label>" +
        '<label>类别<select data-f="type">' + opt(typeOpts, r.type) + "</select></label>" +
        '<label>状态<select data-f="status">' + opt(statusOpts, r.status) + "</select></label>" +
        '<label>标题<input data-f="title" maxlength="40" value="' + esc(r.title) + '"></label>' +
        '<label>有效期<input data-f="when" maxlength="60" value="' + esc(r.when) + '" placeholder="如 至 2026-12-31"></label>' +
        '<label class="src">内容<textarea data-f="value" maxlength="400">' + esc(r.value) + "</textarea></label>" +
        '<label>来源类型<select data-f="sourceKind">' + opt(kindOpts, r.sourceKind) + "</select></label>" +
        '<label class="src">来源说明<input data-f="note" maxlength="80" value="' + esc(r.note) + '" placeholder="谁、哪天、从哪确认的"></label>' +
        "</div>" +
        '<div class="tools"><span class="det">' + (bname ? esc(bname) + " · " : "") + esc(target) + " · " + esc(D.types[r.type]) + (r.when ? " · " + esc(r.when) : "") + (r.target ? "" : " · 未选车型，记为品牌通用") + "</span>" +
        '<button type="button" class="rm" data-rm="' + i + '">删除这条</button></div></div>';
    }).join("");
    document.getElementById("commitbar").hidden = !rows.length;
    document.getElementById("ptip").textContent = rows.length ? "认出 " + rows.length + " 条，红色框的是没认出品牌的，手工选一下。" : "";
  }

  /* ---------- 交互 ---------- */
  document.getElementById("rows").addEventListener("input", function (e) {
    var el = e.target, box = el.closest(".entry");
    if (!box) return;
    var i = +box.getAttribute("data-i"), f = el.getAttribute("data-f");
    if (!f || !(i in rows)) return;
    rows[i][f] = el.value;
    if (f === "brand") { rows[i].target = rows[i].brand; rows[i].scope = "brand"; render(); }
    if (f === "target") { rows[i].scope = el.value ? "model" : "brand"; rows[i].target = el.value || rows[i].brand; }
    if (f === "type") { var b = box.querySelector('[data-f="title"]'); if (b && b.value && DEF_TITLE[el.value] && Object.keys(DEF_TITLE).map(function (k) { return DEF_TITLE[k]; }).indexOf(b.value) >= 0) { b.value = DEF_TITLE[el.value]; rows[i].title = b.value; } }
  });
  document.getElementById("rows").addEventListener("click", function (e) {
    var b = e.target.closest("[data-rm]");
    if (!b) return;
    rows.splice(+b.getAttribute("data-rm"), 1);
    render();
  });
  document.getElementById("parse").addEventListener("click", function () {
    rows = parse(document.getElementById("paste").value);
    render();
    if (!rows.length) toast("没认出条目：每行写一条，品牌写在行首或单独一行。");
  });
  document.getElementById("clear").addEventListener("click", function () {
    document.getElementById("paste").value = "";
    rows = [];
    render();
  });
  document.getElementById("sample").addEventListener("click", function () {
    document.getElementById("paste").value = SAMPLE;
    toast("示例已填入，点“识别并拆条”。");
  });
  document.getElementById("write").addEventListener("click", function () {
    var bad = rows.filter(function (r) { return !r.brand; }).length;
    if (bad) { toast(bad + " 条还没选品牌，写不了。"); return; }
    var arr;
    try { arr = JSON.parse(localStorage.getItem(MANUAL_KEY) || "[]"); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    var added = 0;
    rows.forEach(function (r, i) {
      if (!r.title || !r.value) return;
      arr.push({
        id: "in-" + Date.now().toString(36) + "-" + i, scope: r.scope, target: r.target, type: r.type,
        title: r.title.trim(), value: r.value.trim(), when: r.when.trim(), status: r.status,
        sourceKind: r.sourceKind, sourceNote: r.note.trim(), url: "", note: "",
        createdAt: new Date().toISOString().slice(0, 10)
      });
      added++;
    });
    try {
      localStorage.setItem(MANUAL_KEY, JSON.stringify(arr));
      toast("已写入 " + added + " 条（只在本浏览器）。打开站点即可看到；要进正式数据请点“导出 JSON 文件”。");
    } catch (e) { toast("浏览器不允许写入本地存储。"); }
  });
  document.getElementById("export").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), tool: "admin.html", entries: rows.filter(function (r) { return r.brand; }) }, null, 1)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "政策录入-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast("已导出。把文件发回去，我核对后并进正式数据。");
  });
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 5000);
  }

  /* 示例：重购&推荐购政策趋势研究（2026-12-11 那份 PPT）里的几行 */
  var SAMPLE = [
    "蔚来 ES8",
    "2025Q3｜复购：ES8 车型 12,000 元，其他车型 8,000 元，乐道/萤火虫首任车主 20,000 积分；新车复购 20000 积分 + 500N（截至 2026 年底）",
    "蔚来",
    "2026.4｜推荐人：8张100元推荐购车券+100N，增加月10单上限；受邀人(首购)：取消",
    "小鹏 G7",
    "2025Q3｜复购：电卡 1,500 度/年×6 年（截至 2026 年底）",
    "宝马新世代iX3",
    "2026.11｜BMW/MINI 现有车主增购：享受 15,000 积分",
    "奔驰 GLC300",
    "2026Q4｜增/再购+奔驰金融贷款(好友季)：36期1.49% vs. 36期4.49%(非老车主)；本品置换 9000 置换补贴"
  ].join("\n");

  render();
})();

/* 主流品牌登记表
 * 范围：汽车之家“品牌月销榜”2026 年 10 月的前 66 名（月销 2,000 辆左右以上），再加路虎、雷克萨斯、保时捷、林肯；共 69 个品牌。
 * 每个品牌记：编号 id、汽车之家品牌编号 ah、阵营 camp、10 月名次 rank 和销量 sales。
 * 已有官网清单和政策数据的 7 个品牌（编号不变）也在表里，只是补上阵营和销量。
 * 在 lineups.js 之后加载；其余品牌的车系清单由 main.js 读 data/autohome-lineups.json 之后补进来。
 * 页面上的排法（查到的在前、没查到的在后）由 main.js 按数据自动算，这里不用维护顺序。
 */
(function () {
  "use strict";
  var D = window.POLICY_DATA;

  /* 阵营：新势力按公司，传统车企按所属集团，合资和豪华单独两类 */
  D.camps = [
    { id: "nev", name: "新势力" },
    { id: "hima", name: "鸿蒙智行" },
    { id: "byd", name: "比亚迪" },
    { id: "geely", name: "吉利" },
    { id: "gwm", name: "长城" },
    { id: "chery", name: "奇瑞" },
    { id: "changan", name: "长安" },
    { id: "saic", name: "上汽" },
    { id: "gac", name: "广汽" },
    { id: "dongfeng", name: "东风" },
    { id: "faw", name: "一汽" },
    { id: "baic", name: "北汽" },
    { id: "jv", name: "合资" },
    { id: "premium", name: "豪华" },
    { id: "other", name: "其他" }
  ];

  /* 顺序就是页面上的顺序：先按阵营，阵营里按 10 月名次 */
  var B = [
    { id: "leapmotor", name: "零跑汽车", ah: 318, camp: "nev", rank: 5, sales: 81893 },
    { id: "xiaomi", name: "小米汽车", ah: 489, camp: "nev", rank: 8, sales: 50123 },
    { id: "xpeng", name: "小鹏", ah: 275, camp: "nev", rank: 10, sales: 36911 },
    { id: "li", name: "理想", ah: 345, camp: "nev", rank: 19, sales: 27018 },
    { id: "nio", name: "蔚来", ah: 284, camp: "nev", rank: 32, sales: 18039 },
    { id: "tesla", name: "特斯拉", ah: 133, camp: "nev", rank: 42, sales: 8817 },
    { id: "ledao", name: "乐道", ah: 612, camp: "nev", rank: 43, sales: 8356 },
    { id: "firefly", name: "firefly萤火虫", ah: 629, camp: "nev", rank: 46, sales: 7635 },

    { id: "aito", name: "AITO 问界", ah: 609, camp: "hima", rank: 24, sales: 21095 },
    { id: "shangjie", name: "尚界", ah: 648, camp: "hima", rank: 55, sales: 4400 },
    { id: "luxeed", name: "智界", ah: 595, camp: "hima", rank: 59, sales: 4016 },
    { id: "stelato", name: "享界", ah: 649, camp: "hima", rank: 64, sales: 2976 },

    { id: "byd", name: "比亚迪", ah: 75, camp: "byd", rank: 1, sales: 201860 },
    { id: "fcb", name: "方程豹", ah: 577, camp: "byd", rank: 11, sales: 34761 },
    { id: "denza", name: "腾势", ah: 161, camp: "byd", rank: 38, sales: 13424 },

    { id: "galaxy", name: "吉利银河", ah: 575, camp: "geely", rank: 4, sales: 98907 },
    { id: "geely", name: "吉利汽车", ah: 25, camp: "geely", rank: 7, sales: 60995 },
    { id: "zeekr", name: "极氪", ah: 456, camp: "geely", rank: 30, sales: 18321 },
    { id: "lynk", name: "领克", ah: 279, camp: "geely", rank: 33, sales: 18032 },
    { id: "smart", name: "smart", ah: 45, camp: "geely", rank: 57, sales: 4062 },

    { id: "haval", name: "哈弗", ah: 181, camp: "gwm", rank: 16, sales: 29030 },
    { id: "tank", name: "坦克", ah: 458, camp: "gwm", rank: 41, sales: 9000 },
    { id: "wey", name: "魏牌", ah: 283, camp: "gwm", rank: 44, sales: 7886 },
    { id: "ora", name: "欧拉", ah: 331, camp: "gwm", rank: 49, sales: 6008 },

    { id: "qiyuan", name: "长安启源", ah: 582, camp: "changan", rank: 9, sales: 43882 },
    { id: "deepal", name: "深蓝汽车", ah: 530, camp: "changan", rank: 25, sales: 20901 },
    { id: "changan", name: "长安", ah: 76, camp: "changan", rank: 27, sales: 20600 },
    { id: "avatr", name: "阿维塔", ah: 502, camp: "changan", rank: 65, sales: 2858 },

    { id: "chery", name: "奇瑞", ah: 26, camp: "chery", rank: 22, sales: 24593 },
    { id: "fulwin", name: "奇瑞风云", ah: 634, camp: "chery", rank: 35, sales: 15823 },
    { id: "jetour", name: "捷途", ah: 319, camp: "chery", rank: 36, sales: 14964 },
    { id: "qq", name: "奇瑞QQ", ah: 685, camp: "chery", rank: 37, sales: 14041 },
    { id: "icar", name: "iCAR", ah: 476, camp: "chery", rank: 58, sales: 4040 },
    { id: "jetour-sh", name: "捷途山海", ah: 642, camp: "chery", rank: 63, sales: 3161 },

    { id: "wuling", name: "五菱汽车", ah: 114, camp: "saic", rank: 6, sales: 71408 },
    { id: "mg", name: "MG", ah: 20, camp: "saic", rank: 14, sales: 32059 },
    { id: "imm", name: "智己汽车", ah: 448, camp: "saic", rank: 45, sales: 7846 },
    { id: "huajing", name: "华境", ah: 686, camp: "saic", rank: 47, sales: 7507 },
    { id: "roewe", name: "荣威", ah: 19, camp: "saic", rank: 54, sales: 4506 },

    { id: "aion", name: "埃安", ah: 313, camp: "gac", rank: 15, sales: 29516 },
    { id: "trumpchi", name: "广汽传祺", ah: 82, camp: "gac", rank: 34, sales: 17195 },

    { id: "voyah", name: "岚图汽车", ah: 425, camp: "dongfeng", rank: 39, sales: 11596 },
    { id: "aeolus", name: "东风风神", ah: 113, camp: "dongfeng", rank: 56, sales: 4126 },
    { id: "ep", name: "东风奕派", ah: 597, camp: "dongfeng", rank: 62, sales: 3268 },

    { id: "bestune", name: "奔腾", ah: 95, camp: "faw", rank: 26, sales: 20793 },
    { id: "hongqi", name: "红旗", ah: 91, camp: "faw", rank: 29, sales: 18538 },

    { id: "arcfox", name: "ARCFOX极狐", ah: 272, camp: "baic", rank: 20, sales: 24857 },
    { id: "bj-offroad", name: "北京越野", ah: 27, camp: "baic", rank: 28, sales: 18832 },

    { id: "vw", name: "大众", ah: 1, camp: "jv", rank: 2, sales: 109456 },
    { id: "toyota", name: "丰田", ah: 3, camp: "jv", rank: 3, sales: 109004 },
    { id: "honda", name: "本田", ah: 14, camp: "jv", rank: 17, sales: 28623 },
    { id: "buick", name: "别克", ah: 38, camp: "jv", rank: 23, sales: 24001 },
    { id: "nissan", name: "日产", ah: 63, camp: "jv", rank: 31, sales: 18184 },
    { id: "mazda", name: "马自达", ah: 58, camp: "jv", rank: 40, sales: 11001 },
    { id: "jetta", name: "捷达", ah: 358, camp: "jv", rank: 48, sales: 6321 },
    { id: "hyundai", name: "现代", ah: 12, camp: "jv", rank: 51, sales: 6000 },
    { id: "kia", name: "起亚", ah: 62, camp: "jv", rank: 53, sales: 5213 },
    { id: "ford", name: "福特", ah: 8, camp: "jv", rank: 60, sales: 3944 },

    { id: "bmw", name: "宝马", ah: 15, camp: "premium", rank: 13, sales: 32473 },
    { id: "audi", name: "奥迪", ah: 33, camp: "premium", rank: 18, sales: 27540 },
    { id: "benz", name: "奔驰", ah: 36, camp: "premium", rank: 21, sales: 24767 },
    { id: "cadillac", name: "凯迪拉克", ah: 47, camp: "premium", rank: 50, sales: 6002 },
    { id: "volvo", name: "沃尔沃", ah: 70, camp: "premium", rank: 52, sales: 5740 },
    { id: "audi-audi", name: "奥迪AUDI", ah: 626, camp: "premium", rank: 66, sales: 1960 },
    { id: "lincoln", name: "林肯", ah: 51, camp: "premium", rank: 71, sales: 1396 },
    { id: "lexus", name: "雷克萨斯", ah: 52, camp: "premium", rank: 0, sales: null },
    { id: "porsche", name: "保时捷", ah: 40, camp: "premium", rank: 0, sales: null },
    { id: "landrover", name: "路虎", ah: 49, camp: "premium", rank: 0, sales: null },

    { id: "yijing", name: "奕境", ah: 681, camp: "other", rank: 61, sales: 3612 }
  ];

  D.rankSource = {
    label: "汽车之家 · 品牌月销榜（2026 年 10 月）",
    url: "https://www.autohome.com.cn/rank/1-3-1071-x/2026-10.html",
    month: "2026-10", at: "2026-12-07",
    note: "数据源于行业综合销量，每月 10 日左右更新。雷克萨斯、保时捷、路虎不在这份榜单里，所以没有名次。"
  };

  var byId = {};
  D.brands.forEach(function (b) { byId[b.id] = b; });
  D.brands = B.map(function (x) {
    var b = byId[x.id] || { id: x.id, name: x.name, pending: true };   /* pending = 还没有官网清单和政策数据 */
    b.camp = x.camp; b.rank = x.rank; b.sales = x.sales; b.ah = x.ah;
    if (x.site) b.site = x.site;
    if (x.ch) b.ch = x.ch;
    return b;
  });

  D.notes.method.push("其余 " + D.brands.filter(function (b) { return b.pending; }).length +
    " 个主流品牌先用汽车之家“车型大全”的在售车系列表搭骨架（tools/fetch_lineups.py，2026-12-07 采集），页面上标“待采集”、排在后面；逐个品牌换成官网清单、采到政策后自动排到前面。");
})();

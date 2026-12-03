// v1.1.0/v1.2.1/v1.2.2 时间逻辑 + 卡片/UI 壳识别机械自测：直接加载真实源码文件在 vm 沙箱执行。
// 用法: node test-time-logic.cjs
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const path = require("path");
const SRC = path.join(__dirname, "..", "extension");
const bgSrc = fs.readFileSync(`${SRC}/background.js`, "utf8");
const ctSrc = fs.readFileSync(`${SRC}/content.js`, "utf8");
const sharedSrc = fs.readFileSync(`${SRC}/shared.js`, "utf8");

let pass = 0;
const cases = [];

// ---------- background.js：纯调度函数（P1-1.2 后调度语义来自 shared.js） ----------
const bgSandbox = {
  chrome: {
    runtime: { onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener() {} } },
    storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } },
    alarms: { create() {}, clear: async () => true, onAlarm: { addListener() {} } },
    sidePanel: { setPanelBehavior: async () => {} }
  },
  console,
  importScripts: (...urls) => urls.forEach((u) =>
    vm.runInContext(fs.readFileSync(`${SRC}/${u}`, "utf8"), bgSandbox))
};
vm.createContext(bgSandbox);
vm.runInContext(bgSrc, bgSandbox);

const mkDate = (h, m, s = 0) => ({ getHours: () => h, getMinutes: () => m, getSeconds: () => s });

assert.strictEqual(bgSandbox.toMinutes("18:30"), 1110);
assert.strictEqual(bgSandbox.toMinutes("24:00"), null);
assert.strictEqual(bgSandbox.toMinutes("6:30"), null, "必须两位小时");
assert.strictEqual(bgSandbox.validSchedule({ warmFrom: "06:30", darkFrom: "18:30" }), true);
assert.strictEqual(bgSandbox.validSchedule({ warmFrom: "25:00", darkFrom: "18:30" }), false);
cases.push(["toMinutes/validSchedule 基本解析", true]);

assert.strictEqual(bgSandbox.minutesToNext(390, 1110, mkDate(10, 0)), 510);
assert.strictEqual(bgSandbox.minutesToNext(390, 1110, mkDate(20, 0)), 630);
assert.strictEqual(bgSandbox.minutesToNext(1200, 360, mkDate(13, 0)), 420);
assert.strictEqual(bgSandbox.minutesToNext(1200, 360, mkDate(7, 0)), 780);
assert.strictEqual(bgSandbox.minutesToNext(390, 1110, mkDate(18, 31)), 719);
cases.push(["minutesToNext 常规/跨午夜/贴边", true]);

// ---------- content.js：富 DOM 桩，端到端应用路径 ----------
// v1.3.0（EXEC-005 步骤3／Pro F9＋P3-1/P3-2 桩增补，测试侧非生产——铁律5 不涉产品码）：
//  ①mkEl 增前景色选项 fg（默认＝调色板浅字 #e6e8ee，dark body 继承态近似）与 display 覆盖 disp；
//  ②el.matches 复合选择器桩（tag.class 部分匹配；伪类剥除、后代取末段——桩约定，见 stubMatch）；
//  ③innerText/classList 计数探针 __probe（F5③成本守护：候选门删普查断言＋churn 观测）；
//  ④qSA 约定类合并表随显示类族扩（.mb-rilight/.mb-rlink/.mb-rllink，P3-2）。
const __probe = { inner: 0, churn: 0 };
const famOf = (e) => DISPLAY_CLASSES.filter((c) => e.__cls.has(c));
// 桩匹配语义：逗号分组逐组；组内取最后一个空格分隔段为"目标复合"；段内解析 tag 与 .class；
// ":hover" 等伪类剥除（视为基元素命中，测试确定性简化）；含 :disabled/伪元素/组合器的段＝不命中（回 false）。
function stubMatchCompound(el, compound) {
  const base = compound.replace(/:hover\b/g, "");
  if (/[^\w.\-#[\]]/.test(base) || base.includes(":")) return false; // 含伪类（除已剥 :hover）/属性/组合器＝不模拟
  // v1.3.2（EXEC-007 步骤3，测试侧桩扩展同 EXEC-005 步骤3 先例）：复合段增 #id 支持
  // （sina 审靶面 section#j_comment_nav1）；既有选择器末段无 id＝对既有 61 组惰性零变。
  const m = base.match(/^(?:([a-zA-Z][\w-]*))?((?:[#.][\w-]+)*)$/);
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  const segs = (m[2] || "").match(/[#.][\w-]+/g) || [];
  return segs.every((s) => (s[0] === "." ? el.__cls.has(s.slice(1)) : el.id === s.slice(1)));
}
function stubMatch(el, sel) {
  return sel.split(",").some((part) => {
    const segs = part.trim().split(/\s+/);
    return stubMatchCompound(el, segs[segs.length - 1]);
  });
}
function mkEl(opts) {
  const o = Object.assign({ w: 350, h: 200, bg: "rgb(255,255,255)", text: "文".repeat(100), pos: "static", hasP: true, tag: "DIV", opacity: "1", media: [], children: null, bw: "0px", bc: "rgb(0,0,0)", bgi: "none", fg: "rgb(230,232,238)", disp: "block", id: "" }, opts);
  const el = {
    __cls: new Set(),
    nodeType: 1,
    id: o.id, // v1.3.2（EXEC-007 步骤3 桩扩展）：#id 复合匹配用；产品码零读取＝对既有组惰性
    isConnected: true, // v1.2.12 FIX-3：恢复守卫读取；对 v1.2.11 码为惰性字段（既有 40 组零影响）
    parentElement: o.parent || null, // v1.2.13 R17：有效底上溯读取；无 parent 时为惰性字段
    __bg: o.bg, __pos: o.pos, __op: o.opacity, __fg: o.fg, __disp: o.disp,
    tagName: o.tag,
    __o: o,
    get innerText() { __probe.inner++; return o.text; }, // v1.3.0 F5③：innerText 读取计数探针（对旧码惰性——旧码本就读取）
    getBoundingClientRect: () => ({ width: o.w, height: o.h, top: 0, left: 0 }),
    querySelector: () => (o.hasP ? {} : null),
    querySelectorAll: (sel) => (/img|canvas|svg|video/.test(sel) ? o.media : (sel === "*" && o.children ? o.children : (o.children && /[\w-]/.test(sel) ? o.children.filter((e) => stubMatch(e, sel)) : []))),
    matches: (sel) => stubMatch(el, sel) // v1.3.0 R19-MIN：增量轮 include 根自匹配（对旧码零调用＝惰性桩）
  };
  el.classList = {
    add: (...cs) => { __probe.churn += cs.length; cs.forEach((c) => el.__cls.add(c)); },
    remove: (...cs) => { __probe.churn += cs.length; cs.forEach((c) => el.__cls.delete(c)); },
    contains: (c) => el.__cls.has(c)
  };
  return el;
}
const DISPLAY_CLASSES = ["mb-rinverse", "mb-rilight", "mb-rlink", "mb-rllink"]; // v1.3.0 类族合并表（P3-2）
// v1.3.0 桩侧 CSS 语义镜像：带族类元素的计算前景＝reading.css 族规则值（!important 压过站点色）。
// 真实浏览器由样式层联实现；vm 沙箱无 CSS，gCS.color 按此表返回（E5 尾挥组依赖；对旧码无影响——
// 旧码不读 color）。
function famColor(el) {
  const isA = el.tagName === "A";
  if (el.__cls.has("mb-rinverse")) return isA ? "rgb(23,90,176)" : "rgb(53,45,34)";
  if (el.__cls.has("mb-rilight")) return isA ? "rgb(147,197,253)" : "rgb(230,232,238)";
  if (el.__cls.has("mb-rlink")) return "rgb(53,45,34)";
  if (el.__cls.has("mb-rllink")) return "rgb(230,232,238)";
  return null;
}
const borderProps = (el) => {
  const o = el.__o;
  const sides = {};
  for (const s of ["Top", "Right", "Bottom", "Left"]) {
    sides["border" + s + "Width"] = o.bw;
    sides["border" + s + "Color"] = o.bc;
  }
  return sides;
};

function runContent(state, fakeDate, els, opts = {}) {
  const attrs = {};
  const marked = (c) => els.filter((e) => e.__cls.has(c));
  const mergedMarked = () => [...new Set(["mb-rcard", "mb-rchip", "mb-rdiv", "mb-rborder", "mb-rsurf", ...DISPLAY_CLASSES].flatMap((c) => marked(c)))]; // v1.3.0 合并表随类族扩（P3-2）；v1.3.3b 增 mb-rsurf（surfaceSelectors 白面层）
  const qsaSite = (sel) => els.filter((e) => stubMatch(e, sel)); // R19-MIN include 桩语义（复合匹配，见 stubMatch 注）
  const root = {
    hasAttribute: (n) => n in attrs,
    getAttribute: (n) => (n in attrs ? attrs[n] : null), // 轮6（docs05-2.10）：v1.2.8 scheduleRescan 防抖读 mode，桩按 set 语义对称补齐
    setAttribute: (n, v) => { attrs[n] = v; },
    removeAttribute: (n) => { delete attrs[n]; },
    querySelectorAll: (sel) => (sel.includes("mb-rcard") || DISPLAY_CLASSES.some((d) => sel.includes(d)) ? mergedMarked() : qsaSite(sel))
  };
  const sandbox = {
    document: {
      documentElement: root,
      readyState: opts.readyState || "loading", // 1.2.10：FIX-2 load 分支桩（默认近似 document_idle：load 未到）
      querySelectorAll: (sel) => {
        if (sel.includes("mb-rcard") || DISPLAY_CLASSES.some((d) => sel.includes(d))) return mergedMarked();
        if (sel === "body *") return els;
        if (sel.startsWith("div,")) return els.filter((e) => ["DIV", "SECTION", "ARTICLE", "MAIN", "ASIDE"].includes(e.tagName));
        return qsaSite(sel); // v1.3.0：未知选择器由"恒回全量 els"改为复合匹配（R19 include 可测性，F9④前置；既有调用面无其它选择器串）
      }
    },
    // v1.3.0（R19-MIN）：location 桩默认缺省（＝无站点命中），opts.hostname 注入（对旧码惰性——旧码不读 location）
    location: opts.hostname ? { hostname: opts.hostname } : undefined,
    console: { warn() {} },
    innerWidth: 400,
    innerHeight: opts.innerHeight || 800,
    addEventListener: (n, fn) => { (sandbox.__loadFns = sandbox.__loadFns || []).push({ n, fn }); }, // 1.2.10：FIX-2 load(once) 桩
    getComputedStyle: (el) => {
      sandbox.__gcCalls = (sandbox.__gcCalls || 0) + 1;
      return Object.assign(
        { backgroundColor: el.__bg, position: el.__pos, display: el.__disp ?? "block", visibility: "visible", opacity: el.__op ?? "1", backgroundImage: el.__o ? el.__o.bgi : "none", color: famColor(el) ?? (el.__fg ?? "rgb(230,232,238)") }, // v1.3.0：F9① color 字段（族类时＝CSS 镜像值）＋F9② display 覆盖（默认浅字＝dark body 继承态近似）
        el.__o ? borderProps(el) : {}
      );
    },
    setTimeout: (fn, ms) => { (sandbox.__timers = sandbox.__timers || []).push({ fn, ms: ms || 0 }); return sandbox.__timers.length; }, // 1.2.10：带 delay 记录，R11 组只 flush 300ms 防抖、隔离 2.5s 一次性回扫
    performance: { now: (() => { let k = 0; return () => ++k; })() },
    MutationObserver: function (cb) { this.observe = () => { sandbox.__mo = true; sandbox.__moCb = cb; }; },
    Date: function () { return { getHours: () => fakeDate[0], getMinutes: () => fakeDate[1], getSeconds: () => 0 }; },
    Promise,
    chrome: {
      runtime: { id: "ext", onMessage: { addListener() {} } },
      storage: {
        local: {
          get: (defaults) => {
            const payload = {
              readingMode: state.mode ?? defaults.readingMode,
              readingSchedule: state.sched ?? defaults.readingSchedule
            };
            if (opts.deferStorage) {
              // v1.2.11 竞态桩：storage 回读可控延迟 resolve（桩件非判据本体）
              return new Promise((resolve) => { sandbox.__resolveStorage = () => resolve(payload); });
            }
            return Promise.resolve(payload);
          }
        },
        onChanged: { addListener: (fn) => { sandbox.__storageChangedCb = fn; } }
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(sharedSrc, sandbox); // 模拟 manifest content_scripts 首位 shared.js
  __probe.inner = 0; __probe.churn = 0; // v1.3.0 F5③：成本探针以产品运行段为计数窗（预置态不计）
  vm.runInContext(ctSrc, sandbox);
  return new Promise((resolve) => setImmediate(() => setImmediate(() => resolve({ attrs, els, sandbox }))));
}

(async () => {
  const t = async (label, state, date, expect) => {
    const { attrs } = await runContent(state, date, []);
    const got = attrs["data-mb-reading-mode"] || "off";
    assert.strictEqual(got, expect, `${label}: got ${got}, want ${expect}`);
    cases.push([label, true]);
  };

  await t("手动 dark", { mode: "dark" }, [10, 0], "dark");
  await t("手动 off", { mode: "off" }, [22, 0], "off");
  await t("auto 常规区间-日间→warm", { mode: "auto", sched: { warmFrom: "06:30", darkFrom: "18:30" } }, [10, 0], "warm");
  await t("auto 常规区间-夜间→dark", { mode: "auto", sched: { warmFrom: "06:30", darkFrom: "18:30" } }, [20, 0], "dark");
  await t("auto 边界含起点 06:30→warm", { mode: "auto", sched: { warmFrom: "06:30", darkFrom: "18:30" } }, [6, 30], "warm");
  await t("auto 边界不含终点 18:30→dark", { mode: "auto", sched: { warmFrom: "06:30", darkFrom: "18:30" } }, [18, 30], "dark");
  await t("auto 跨午夜 23:00→warm", { mode: "auto", sched: { warmFrom: "20:00", darkFrom: "06:00" } }, [23, 0], "warm");
  await t("auto 跨午夜 12:00→dark", { mode: "auto", sched: { warmFrom: "20:00", darkFrom: "06:00" } }, [12, 0], "dark");
  await t("auto 非法时间回退 warm", { mode: "auto", sched: { warmFrom: "25:00", darkFrom: "99:99" } }, [12, 0], "warm");
  await t("未知模式回退 off", { mode: "banana" }, [12, 0], "off");

  // ---------- v1.2.1 卡片识别断言 ----------
  const card = mkEl({});                                   // 白底大卡
  const small = mkEl({ h: 30 });                            // 太矮
  const narrow = mkEl({ w: 100 });                          // 太窄（<35%×400）
  const fixed = mkEl({ pos: "fixed" });                     // 悬浮件
  const darkbg = mkEl({ bg: "rgb(28,30,36)" });             // 本来就深
  const short = mkEl({ text: "短" });                       // 文本不足
  const noP = mkEl({ hasP: false });                        // 无块级文字
  const els = [card, small, narrow, fixed, darkbg, short, noP];
  const r1 = await runContent({ mode: "dark" }, [22, 0], els);
  assert.ok(card.__cls.has("mb-rcard"), "白底正文卡应被标记");
  for (const e of [small, narrow, fixed, darkbg, short, noP]) {
    assert.ok(!e.__cls.has("mb-rcard"), "排除项被误标记：" + JSON.stringify(e.__bg));
  }
  cases.push(["dark 卡片识别：命中1/排除6", true]);

  const els2 = [mkEl({})];
  els2[0].__cls.add("mb-rcard"); // 预置“上次标记过”状态，验证 off 会清除
  const r2 = await runContent({ mode: "off" }, [22, 0], els2);
  assert.ok(!els2[0].__cls.has("mb-rcard"), "off 模式应清除卡片标记");
  cases.push(["off 清除卡片标记", true]);

  const warmCard = mkEl({});
  await runContent({ mode: "warm" }, [10, 0], [warmCard]);
  assert.ok(warmCard.__cls.has("mb-rcard"), "warm 也标记浅色卡");
  cases.push(["warm 卡片识别", true]);

  // ---------- v1.2.2 UI 壳（chip）识别断言：尺寸参数取自真机 jzzglod.site 探针实测 ----------
  const strip = mkEl({ w: 400, h: 49, hasP: false, text: "" });            // 标签条 #tabs
  const qrbar = mkEl({ w: 387, h: 84, hasP: false, text: "公众号" });       // 无块级文字标签、文本<80
  const pill = mkEl({ w: 112, h: 32, hasP: false, text: "" });             // 胶囊 .tab
  const btn = mkEl({ tag: "BUTTON", w: 112, h: 32 });                      // 表单控件
  const plate = mkEl({ w: 300, h: 300, hasP: false, text: "", media: [mkEl({ w: 260, h: 260 })] }); // 纯图版：图片占75%、无文字
  const plateMix = mkEl({ w: 387, h: 84, hasP: false, text: "公众号:霄夜简要", media: [mkEl({ w: 120, h: 120 })] }); // 图文混排（真机二维码条）
  const veil = mkEl({ bg: "rgba(255,255,255,0.16)" });                     // 半透明白纱（v1.2.1 误判回归项）
  const dim = mkEl({ opacity: "0.1" });                                     // 低透明度
  const chipEls = [strip, qrbar, pill, btn, plate, plateMix, veil, dim];
  await runContent({ mode: "dark" }, [22, 0], chipEls);
  for (const e of [strip, qrbar, pill, plateMix]) assert.ok(e.__cls.has("mb-rchip"), "UI 壳应标 mb-rchip");
  for (const e of [btn, plate, veil, dim]) assert.ok(!e.__cls.has("mb-rchip"), "chip 排除项被误标记");
  assert.ok(!veil.__cls.has("mb-rcard"), "半透明白纱不得标卡片（alpha 回归）");
  cases.push(["dark chip 识别：命中4/排除4 + alpha 回归", true]);

  const bigCard = mkEl({});
  await runContent({ mode: "dark" }, [22, 0], [bigCard]);
  assert.ok(bigCard.__cls.has("mb-rcard") && !bigCard.__cls.has("mb-rchip"), "卡片与 chip 互斥");
  cases.push(["卡片/chip 互斥", true]);

  const keepEls = [mkEl({})];
  keepEls[0].__cls.add("mb-rchip"); // 预置“上次标记过”状态
  await runContent({ mode: "off" }, [22, 0], keepEls);
  assert.ok(!keepEls[0].__cls.has("mb-rchip"), "off 应清除 chip 标记");
  cases.push(["off 清除 chip 标记", true]);

  const warmChip = mkEl({ w: 400, h: 49, hasP: false, text: "" });
  await runContent({ mode: "warm" }, [10, 0], [warmChip]);
  assert.ok(warmChip.__cls.has("mb-rchip"), "warm 也标记 chip");
  cases.push(["warm chip 识别", true]);

  // ---------- v1.2.3 分隔细条（rdiv）识别断言：尺寸取自真机审计（1px 白条 w=407） ----------
  const line = mkEl({ w: 400, h: 2, hasP: false, text: "" });                 // 真机分隔条原型
  const lineDark = mkEl({ w: 400, h: 2, hasP: false, text: "", bg: "rgb(28,30,36)" }); // 深色线不改
  const lineTall = mkEl({ w: 400, h: 12, hasP: false, text: "" });            // 超 8px 不算细条
  const lineNarrow = mkEl({ w: 40, h: 2, hasP: false, text: "" });            // <15% 视口（v1.2.4 门槛 25%→15%）
  const lineVeil = mkEl({ w: 400, h: 2, hasP: false, text: "", bg: "rgba(255,255,255,0.3)" }); // 半透明
  const lineFixed = mkEl({ w: 400, h: 2, hasP: false, text: "", pos: "fixed" });
  const divEls = [line, lineDark, lineTall, lineNarrow, lineVeil, lineFixed];
  await runContent({ mode: "warm" }, [10, 0], divEls);
  assert.ok(line.__cls.has("mb-rdiv"), "浅色细条应标 mb-rdiv");
  for (const e of [lineDark, lineTall, lineNarrow, lineVeil, lineFixed]) {
    assert.ok(!e.__cls.has("mb-rdiv"), "rdiv 排除项被误标记");
  }
  assert.ok(!strip.__cls.has("mb-rdiv"), "49px 标签条只标 chip 不标 rdiv");
  cases.push(["rdiv 分隔条：命中1/排除6", true]);

  const keepDiv = [mkEl({ w: 400, h: 2, hasP: false, text: "" })];
  keepDiv[0].__cls.add("mb-rdiv");
  await runContent({ mode: "off" }, [22, 0], keepDiv);
  assert.ok(!keepDiv[0].__cls.has("mb-rdiv"), "off 应清除 rdiv 标记");
  cases.push(["off 清除 rdiv 标记", true]);

  // ---------- v1.2.4 新增：border 型分隔线 / 渐变浅底 / 懒加载观察器 ----------
  const liLine = mkEl({ w: 380, h: 44, hasP: false, text: "", bg: "rgba(0,0,0,0)", bw: "1px", bc: "rgb(243,244,246)" }); // li{border-bottom:1px 白}
  const thickBorder = mkEl({ w: 380, h: 44, hasP: false, text: "", bg: "rgba(0,0,0,0)", bw: "5px", bc: "rgb(243,244,246)" });
  const darkBorder = mkEl({ w: 380, h: 44, hasP: false, text: "", bg: "rgba(0,0,0,0)", bw: "1px", bc: "rgb(45,55,72)" });
  const halfBorder = mkEl({ w: 380, h: 44, hasP: false, text: "", bg: "rgba(0,0,0,0)", bw: "1px", bc: "rgba(255,255,255,0.4)" });
  const borderEls = [liLine, thickBorder, darkBorder, halfBorder];
  await runContent({ mode: "warm" }, [10, 0], borderEls);
  assert.ok(liLine.__cls.has("mb-rborder"), "1px 浅色边框应标 mb-rborder");
  for (const e of [thickBorder, darkBorder, halfBorder]) {
    assert.ok(!e.__cls.has("mb-rborder"), "rborder 排除项被误标记：" + JSON.stringify([e.__o.bw, e.__o.bc]));
  }
  assert.ok(!liLine.__cls.has("mb-rdiv") && !liLine.__cls.has("mb-rchip"), "border 型不应误标 rdiv/chip");
  cases.push(["rborder 边框分隔线：命中1/排除3 + 类型互斥", true]);

  const gradCard = mkEl({ bg: "rgba(0,0,0,0)", bgi: "linear-gradient(180deg, rgba(255,255,255,0.9), rgba(255,255,255,0.6))" });
  const gradPhoto = mkEl({ w: 350, h: 240, bg: "rgba(0,0,0,0)", bgi: "linear-gradient(180deg, rgba(20,40,80,0.9), #123)" }); // 深色渐变不动
  const gradEls = [gradCard, gradPhoto];
  const rg = await runContent({ mode: "dark" }, [22, 0], gradEls);
  assert.ok(gradCard.__cls.has("mb-rcard"), "浅色渐变底应标卡片（深色模式防白纸浅字）");
  assert.ok(!gradPhoto.__cls.has("mb-rcard") && !gradPhoto.__cls.has("mb-rchip"), "深色渐变不改");
  cases.push(["渐变浅底并入卡片判定", true]);

  assert.ok(rg.sandbox.__mo === true, "应注册 MutationObserver（懒加载重扫）");
  cases.push(["MutationObserver 已注册", true]);

  const keepBorder = [mkEl({ w: 380, h: 44, hasP: false, text: "", bg: "rgba(0,0,0,0)", bw: "1px", bc: "rgb(243,244,246)" })];
  keepBorder[0].__cls.add("mb-rborder");
  await runContent({ mode: "off" }, [22, 0], keepBorder);
  assert.ok(!keepBorder[0].__cls.has("mb-rborder"), "off 应清除 rborder 标记");
  cases.push(["off 清除 rborder 标记", true]);

  // ---------- v1.2.5 扫描上限回归：真机 jzzglod 8620 元素、footer 分隔线 index 8494，
  //             v1.2.4 的 4000 截断必漏；9000 上限下 4050 位细条必须命中 ----------
  const many = [];
  for (let i = 0; i < 4100; i++) many.push(mkEl({ w: 10, h: 10, hasP: false, text: "" })); // 小碎片：宽<15%vw 不命中
  const tailLine = mkEl({ w: 400, h: 2, hasP: false, text: "" });
  many[4050] = tailLine;
  await runContent({ mode: "warm" }, [10, 0], many);
  assert.ok(tailLine.__cls.has("mb-rdiv"), "4050 位分隔条应被 9000 上限扫到（截断回归）");
  assert.ok(!many[100].__cls.has("mb-rdiv") && !many[100].__cls.has("mb-rchip"), "小碎片不应误标");
  cases.push(["扫描上限 9000：尾部细条命中", true]);

  // ---------- v1.2.6 P1-1.2 结构守护：调度语义单一来源，杜绝三份拷贝复发 ----------
  const panelSrc = fs.readFileSync(`${SRC}/panel.js`, "utf8");
  const man = JSON.parse(fs.readFileSync(`${SRC}/manifest.json`, "utf8"));
  const html = fs.readFileSync(`${SRC}/panel.html`, "utf8");
  const DEF_RE = /function\s+(toMinutes|effectiveMode|validSchedule|minutesToNext)\s*\(/;
  for (const [f, txt] of [["background.js", bgSrc], ["content.js", ctSrc], ["panel.js", panelSrc]]) {
    assert.ok(!DEF_RE.test(txt), `${f} 不得自带调度函数定义（须用 shared.js）`);
  }
  assert.ok(/importScripts\(["']shared\.js["']\)/.test(bgSrc), "background 须 importScripts shared.js");
  assert.ok(!/TIME_RE/.test(panelSrc), "panel.js 不得残留已废除的 TIME_RE 引用");
  assert.deepStrictEqual(man.content_scripts[0].js, ["shared.js", "content.js"], "content_scripts 首位须为 shared.js");
  const shIdx = html.indexOf("shared.js"), pjIdx = html.indexOf("panel.js");
  assert.ok(shIdx !== -1 && pjIdx !== -1 && shIdx < pjIdx, "panel.html 须先 shared.js 后 panel.js");
  cases.push(["单一来源结构守护（禁重复定义/挂载顺序/死引用）", true]);

  // ---------- v1.2.6 语义矩阵：shared.effectiveMode 定标（warm==dark→warm；非法→off） ----------
  const shSandbox = { Date: function () { return { getHours: () => 12, getMinutes: () => 0, getSeconds: () => 0 }; } };
  vm.createContext(shSandbox);
  vm.runInContext(sharedSrc, shSandbox);
  assert.strictEqual(shSandbox.effectiveMode("auto", { warmFrom: "10:00", darkFrom: "10:00" }), "warm", "warm==dark 恒 warm");
  assert.strictEqual(shSandbox.effectiveMode("banana", {}), "off", "非法模式→off");
  assert.strictEqual(shSandbox.effectiveMode("auto", { warmFrom: "25:00", darkFrom: "x" }), "warm", "非法时间→warm");
  assert.strictEqual(shSandbox.effectiveMode("auto", { warmFrom: "06:30", darkFrom: "18:30" }), "warm", "12:00 在区间内");
  const eqd = await runContent({ mode: "auto", sched: { warmFrom: "10:00", darkFrom: "10:00" } }, [12, 0], []);
  assert.strictEqual(eqd.attrs["data-mb-reading-mode"], "warm", "content 端到端与 shared 语义一致（warm==dark）");
  cases.push(["effectiveMode 定标矩阵＋content 端到端一致", true]);

  // ---------- v1.2.6 P2-2.1 校验器自测：加一个未用权限必须让 validate 变红 ----------
  const { execFileSync } = require("child_process");
  const path = require("path");
  const fsx = require("fs");
  const tmp = path.join(__dirname, "_selftest");
  fsx.rmSync(tmp, { recursive: true, force: true });
  fsx.mkdirSync(tmp, { recursive: true });
  for (const f of fsx.readdirSync(SRC)) {
    const s = path.join(SRC, f), d = path.join(tmp, f);
    if (fsx.statSync(s).isFile()) fsx.copyFileSync(s, d);
  }
  fsx.cpSync(path.join(SRC, "icons"), path.join(tmp, "icons"), { recursive: true });
  const m2 = JSON.parse(fsx.readFileSync(path.join(tmp, "manifest.json"), "utf8"));
  m2.permissions.push("cookies");
  fsx.writeFileSync(path.join(tmp, "manifest.json"), JSON.stringify(m2, null, 2));
  // R10：同时注入方法级禁用调用（tabs.remove + action.setTitle），验证 #12 扩充面
  fsx.appendFileSync(path.join(tmp, "content.js"), "\nchrome.tabs.remove(1);\nchrome.action.setTitle({ title: 'x' });\n");
  let red = false, redOut = "";
  try {
    execFileSync(process.env.PY312 || "python",
      [path.join(__dirname, "validate.py"), tmp], { stdio: "pipe" });
  } catch (e) { red = true; redOut = String(e.stdout || "") + String(e.stderr || ""); }
  assert.ok(red, "声明未用权限＋方法级禁用调用必须让 validate 变红");
  assert.ok(/多余=\[.*cookies.*\]/.test(redOut), "#17 未拦多余权限：" + redOut.slice(-200));
  assert.ok(/方法违规=\[[^\]]*tabs\.remove/.test(redOut) && /方法违规=\[[^\]]*setTitle/.test(redOut),
    "#12 方法级扩充未生效：" + (redOut.match(/方法违规=[^\n]*/) || [""])[0]);
  fsx.rmSync(tmp, { recursive: true, force: true });
  cases.push(["validate#17+#12 自测：多余权限/方法级禁用必红（桩已除）", true]);

  // ---------- v1.2.6 P1-1.3 成本守护：非卡片元素在 markShells 只被 getComputedStyle 一次
  //             （v1.2.5 双遍结构会是 2×；用例取 400 个小尺寸元素＝全部够不到卡片门槛，
  //             旧结构 chip 遍 400＋divider 遍 400＝800，新结构单遍＝400，上限取 600） ----------
  {
    const costEls = [];
    for (let i = 0; i < 400; i++) costEls.push(mkEl({ w: 100, h: 20, hasP: false, text: "短" }));
    const costSandbox = (await runContent({ mode: "dark" }, [22, 0], costEls)).sandbox;
    assert.ok(costSandbox.__gcCalls <= 600,
      `单遍成本守护：实测 ${costSandbox.__gcCalls} 次 getComputedStyle，上限 600（双遍旧结构＝800）`);
    cases.push(["P1-1.3 单遍扫描成本守护（gc 调用数上限）", true]);
  }

  // ---------- v1.2.7 R9 计时埋点：初扫计数与只读性（埋点不得改标记行为——上面各组已护） ----------
  {
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], []);
    const st = sandbox.__mbReadingScanStats;
    assert.ok(st && st.rounds === 1 && st.rescanRounds === 0 && st.lastMs >= 0 && st.maxMs === st.lastMs,
      `埋点计数异常：${JSON.stringify(st)}`);
    cases.push(["R9 计时埋点计数（rounds=1/rescan=0/lastMs=maxMs）", true]);
  }

  // ---------- v1.2.8 R11 增量重扫：批内新增子树标记＋旧标记保留；>64 根批回退全量 ----------
  {
    const oldCard = mkEl({});
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], [oldCard]);
    assert.ok(oldCard.__cls.has("mb-rcard"), "初扫卡片标记基线");
    const flush = () => { const ts = sandbox.__timers || []; sandbox.__timers = []; ts.filter((t) => t.ms === 300).forEach((t) => t.fn()); }; // 只 flush 增量防抖：2.5s 一次性全量回扫走全量 clear，会污染本组“增量不清旧标记”前提
    const newChip = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    sandbox.__moCb([{ addedNodes: [newChip], type: "childList" }]);
    flush();
    assert.ok(newChip.__cls.has("mb-rchip"), "增量：批内新 UI 壳被标记");
    assert.ok(oldCard.__cls.has("mb-rcard"), "增量：旧标记不被清除（无全量 clear）");
    assert.strictEqual(sandbox.__mbReadingScanStats.incrementalRounds, 1, "增量计数=1");
    assert.strictEqual(sandbox.__mbReadingScanStats.fallbackFullRescans, 0, "小批不应回退");
    const big = [];
    for (let i = 0; i < 65; i++) big.push(mkEl({ w: 100, h: 10, hasP: false, text: "" }));
    sandbox.__moCb([{ addedNodes: big, type: "childList" }]);
    flush();
    assert.strictEqual(sandbox.__mbReadingScanStats.fallbackFullRescans, 1, "65 根批必须回退全量（护栏）");
    assert.ok(oldCard.__cls.has("mb-rcard"), "回退全量后既有卡片重标不误删");
    cases.push(["R11 增量重扫＋超限回退护栏", true]);
  }

  // ---------- v1.2.10 P1-1.7 第3轮：FIX-1 标记子树浅底后代补标 / FIX-2 一次性延迟全量回扫 ----------
  {
    // FIX-1 场景 A（people RC-A 签名）：rcard 子树内 40×16 浅底块——面积 640 < minArea 1600，
    // 旧码 chip 分支够不到、又不在 body* 顶层候选里 → 必须由子树扫描补标。
    const hostCard = mkEl({});                                        // 白底大卡 → mb-rcard
    const innerLight = mkEl({ w: 40, h: 16, hasP: false, text: "", bg: "rgb(247,247,246)" });
    const preBorder = mkEl({ w: 60, h: 30, hasP: false, text: "", bg: "rgb(255,255,255)" });
    preBorder.__cls.add("mb-rborder");                                // 已有 mb-* → 互斥跳过
    const formBtn = mkEl({ tag: "BUTTON", w: 100, h: 30, bg: "rgb(255,255,255)" });
    const plate = mkEl({ w: 300, h: 300, hasP: false, text: "", media: [mkEl({ w: 260, h: 260 })], bg: "rgb(255,255,255)" });
    const dimKid = mkEl({ w: 60, h: 30, hasP: false, text: "", opacity: "0.1", bg: "rgb(255,255,255)" });
    hostCard.__o.children = [innerLight, preBorder, formBtn, plate, dimKid];
    await runContent({ mode: "dark" }, [22, 0], [hostCard]);
    assert.ok(hostCard.__cls.has("mb-rcard"), "宿主卡片应被标记");
    assert.ok(innerLight.__cls.has("mb-rchip"), "标记子树内浅底后代应补标 mb-rchip（FIX-1）");
    for (const [e, why] of [[preBorder, "已有 mb-* 类"], [formBtn, "表单标签"], [plate, "纯图版"], [dimKid, "低透明度"]]) {
      assert.ok(!e.__cls.has("mb-rchip"), "子树扫描排除项被误标（" + why + "）");
    }
    cases.push(["FIX-1 标记子树补标：命中1/排除4", true]);
  }
  {
    // FIX-1 场景 B（真机尺寸复刻 380×36＝13,680px²）：innerHeight 覆写使 minArea=14,000
    // > 13,680 → chip 分支必漏，只能由子树扫描命中（people div.jsnews 同构）。
    const hostB = mkEl({ w: 400, h: 200, bg: "rgb(255,255,255)" });
    const jsnews = mkEl({ w: 380, h: 36, hasP: false, text: "", bg: "rgb(247,247,246)" });
    hostB.__o.children = [jsnews];
    const outside = mkEl({ w: 40, h: 16, hasP: false, text: "", bg: "rgb(247,247,246)" }); // 宿主外，不得扩面
    await runContent({ mode: "dark" }, [22, 0], [hostB, outside], { innerHeight: 7000 });
    assert.ok(jsnews.__cls.has("mb-rchip"), "380×36 低于面积阈值仍应由子树扫描命中（阈值豁免）");
    assert.ok(!outside.__cls.has("mb-rchip"), "标记子树外不得扩面补标");
    cases.push(["FIX-1 面积阈值豁免（380×36/minArea 14,000）＋不扩面", true]);
  }
  {
    // FIX-2：初扫后恰好一次延迟全量回扫；定时器先到、重复调用与 load 后到均不得双跑
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], []);
    const st = sandbox.__mbReadingScanStats;
    assert.strictEqual(st.rounds, 1, "初扫 rounds=1");
    assert.strictEqual(st.rescanRounds, 0, "初扫不计 rescan");
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    assert.strictEqual(late.length, 1, "初扫后应恰安排 1 个 2.5s 延迟回扫定时器");
    late[0].fn();
    assert.strictEqual(st.rounds, 2, "延迟回扫执行一次（rounds=2）");
    assert.strictEqual(st.rescanRounds, 1, "延迟回扫计入 rescanRounds");
    late[0].fn();
    (sandbox.__loadFns || []).forEach((f) => f.fn());
    assert.strictEqual(st.rounds, 2, "flag 防重：定时器重复/load 后到均不得双跑");
    cases.push(["FIX-2 一次性延迟回扫（dark，exactly-once）", true]);
  }
  {
    // FIX-2：load 先到路径（warm）；定时器后到不得双跑（readyState 第三触发已按 Spec v1.1 删除）
    const { sandbox } = await runContent({ mode: "warm" }, [10, 0], []);
    const st = sandbox.__mbReadingScanStats;
    const loadFns = (sandbox.__loadFns || []).slice();
    assert.strictEqual(loadFns.length, 1, "load 监听应注册一次（once）");
    loadFns[0].fn();
    assert.strictEqual(st.rounds, 2, "load 先到即执行回扫");
    (sandbox.__timers || []).slice().forEach((t) => t.fn());
    assert.strictEqual(st.rounds, 2, "定时器后到不得双跑");
    cases.push(["FIX-2 load 先到/双触发不双跑", true]);
  }
  {
    // FIX-2：off 态零动作（定时器与 load 都不得触发扫描）
    const { sandbox } = await runContent({ mode: "off" }, [22, 0], []);
    const st = sandbox.__mbReadingScanStats;
    (sandbox.__timers || []).slice().forEach((t) => t.fn());
    (sandbox.__loadFns || []).forEach((f) => f.fn());
    assert.strictEqual(st.rounds, 0, "off 态延迟回扫零动作");
    assert.strictEqual(st.rescanRounds, 0, "off 态不增 rescanRounds");
    cases.push(["FIX-2 off 态零动作", true]);
  }
  {
    // v1.2.11 竞态回归（Spec v1.1 条件3）：readyState=complete＋storage 延迟 resolve——
    // arm 必须晚于回读/apply：回读前零 timer/listener；回读后延迟回扫恰好一次。
    const { sandbox, attrs } = await runContent({ mode: "dark" }, [22, 0], [], { readyState: "complete", deferStorage: true });
    const st = sandbox.__mbReadingScanStats;
    assert.strictEqual((sandbox.__timers || []).length, 0, "storage 回读前不得挂定时器（旧码 arm 早于 refresh 必红）");
    assert.strictEqual((sandbox.__loadFns || []).length, 0, "storage 回读前不得挂 load 监听");
    assert.strictEqual(st.rounds, 0, "storage 回读前零扫描");
    sandbox.__resolveStorage();
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(attrs["data-mb-reading-mode"], "dark", "回读后 mode 已定");
    assert.strictEqual(st.rounds, 1, "回读后初扫一次");
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    assert.strictEqual(late.length, 1, "回读后恰挂 1 个 2.5s 回扫");
    assert.strictEqual((sandbox.__loadFns || []).length, 1, "回读后挂 1 个 load(once)");
    late[0].fn();
    assert.strictEqual(st.rounds, 2, "延迟回扫恰好执行一次");
    late[0].fn();
    (sandbox.__loadFns || []).forEach((f) => f.fn());
    assert.strictEqual(st.rounds, 2, "双触发竞态不双跑");
    cases.push(["FIX-2 竞态：storage 延迟 resolve＋complete 页恰好一次", true]);
  }
  {
    // v1.2.11 竞态回归：off 延迟 resolve——回读前零挂载，回读后 off 零触发零扫描。
    const { sandbox, attrs } = await runContent({ mode: "off" }, [22, 0], [], { readyState: "complete", deferStorage: true });
    const st = sandbox.__mbReadingScanStats;
    assert.strictEqual((sandbox.__timers || []).length, 0, "off 回读前零定时器");
    sandbox.__resolveStorage();
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(attrs["data-mb-reading-mode"], undefined, "off 不设 mode 属性");
    assert.strictEqual(st.rounds, 0, "off 回读后零扫描");
    assert.strictEqual((sandbox.__timers || []).length, 0, "off 不挂延迟回扫定时器");
    assert.strictEqual((sandbox.__loadFns || []).length, 0, "off 不挂 load 监听");
    cases.push(["FIX-2 竞态：storage 延迟 resolve off 零触发", true]);
  }
  {
    // v1.2.11 生命周期：首次 off 不挂触发；已 arm 后 off 触发释放 armed，切 dark 重 arm；
    // 旧 pending trigger 与新增 trigger 共享 done 闸，回扫仍恰好一次。
    const state = { mode: "off" };
    const { sandbox } = await runContent(state, [22, 0], []);
    const st = sandbox.__mbReadingScanStats;
    assert.strictEqual((sandbox.__timers || []).length, 0, "首次 off 不挂触发");
    state.mode = "dark";
    sandbox.__storageChangedCb({ readingMode: { newValue: "dark" } }, "local");
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(st.rounds, 1, "切 dark 后 apply 初扫");
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    assert.strictEqual(late.length, 1, "切 dark 后重 arm 一个 2.5s 回扫");
    // 已 arm 后切 off，再让旧触发空跑一次：flag 不消费，armed 释放
    state.mode = "off";
    sandbox.__storageChangedCb({ readingMode: { newValue: "off" } }, "local");
    await new Promise((r) => setImmediate(r));
    late[0].fn();
    assert.strictEqual(st.rounds, 1, "off 触发不执行回扫");
    // 再切 dark：apply 初扫＋重新 arm；旧 load 监听仍挂着，先触发它应完成唯一一次回扫
    state.mode = "dark";
    sandbox.__storageChangedCb({ readingMode: { newValue: "dark" } }, "local");
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(st.rounds, 2, "off→dark 后 apply 再扫一次");
    const newLate = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    assert.strictEqual(newLate.length, 2, "重 arm 后新旧 2.5s 触发并存（done 闸防双跑）");
    const loadFns = (sandbox.__loadFns || []).slice();
    assert.strictEqual(loadFns.length, 2, "重 arm 后新旧 load 监听并存（once＋done 闸）");
    loadFns[0].fn(); // 旧 pending load 先到
    assert.strictEqual(st.rounds, 3, "旧触发完成唯一一次延迟回扫");
    newLate.forEach((t) => t.fn());
    loadFns.slice(1).forEach((f) => f.fn());
    assert.strictEqual(st.rounds, 3, "新增/剩余触发不双跑");
    assert.strictEqual(st.rescanRounds, 1, "生命周期内延迟回扫恰好 1 次");
    cases.push(["FIX-2 生命周期：off→dark 重 arm＋旧触发不双跑", true]);
  }

  // ---------- v1.2.12 FIX-3 先标优先继承（SPEC-002 §3；EXEC-002 v1.1 步骤4） ----------
  // apply（warm/dark 全量重建）与 lateRescan 两条路径共用 markContentCards 的 !scope 分支，
  // 一组桩覆盖两者（REVIEW-SPEC002-pro F3①：经典复现以 lateRescan 路径为准，apply 同构）。
  {
    // ① transition 旧值桩（p-b-navbar 复现）：初扫已标 → 延迟全量回扫 clear 后同任务首帧
    // computed 底色读旧覆盖色（非浅）→ 本轮判浅失败 → 原标记保留。旧码必红（clear→miss）。
    const bar = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], [bar]);
    assert.ok(bar.__cls.has("mb-rchip"), "①基线：初扫标记 mb-rchip");
    bar.__bg = "rgb(35,40,52)"; // transition 首帧：删类后读数＝上一模式覆盖色（不浅）
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    late[0].fn();
    assert.ok(bar.__cls.has("mb-rchip"), "FIX-3：已标且判浅失败元素保留原标记（先标优先继承）");
    assert.strictEqual([...bar.__cls].filter((c) => c.startsWith("mb-")).length, 1, "回贴仅原类集：不叠类无第五类");
    cases.push(["FIX-3① transition 旧值→原标记保留（lateRescan 经典复现）", true]);
  }
  {
    // ② off 全清红线：off 直调 clearContentCards，恢复逻辑不得使其"清后又回贴"。
    const offEls = [mkEl({ w: 400, h: 49, hasP: false, text: "", bg: "rgb(35,40,52)" })];
    offEls[0].__cls.add("mb-rchip"); // 预置"已标＋判浅失败"形态——若误把恢复写进 clearContentCards 本体，本组必红
    await runContent({ mode: "off" }, [22, 0], offEls);
    assert.strictEqual(offEls[0].__cls.size, 0, "off→全清，清后无回贴（红线）");
    cases.push(["FIX-3② off 全清不变（红线回归）", true]);
  }
  {
    // ③ 未标元素不受影响：快照只含 clear 前已标元素，未标者全量重建后仍零类。
    const darkEl = mkEl({ w: 400, h: 49, hasP: false, text: "", bg: "rgb(35,40,52)" });
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], [darkEl]);
    assert.strictEqual(darkEl.__cls.size, 0, "③基线：非浅面初扫未标");
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    late[0].fn();
    assert.strictEqual(darkEl.__cls.size, 0, "FIX-3：未标元素不在快照内，恢复不误伤");
    cases.push(["FIX-3③ 未标元素不受影响", true]);
  }
  {
    // ④ 四类互斥不叠：本轮新判命中的元素以新判定为准，旧类不回贴不叠加。
    const flip = mkEl({}); // 350×200 白底含文 → 本轮命中 rcard
    flip.__cls.add("mb-rchip"); // 上一轮标记
    await runContent({ mode: "dark" }, [22, 0], [flip]);
    assert.ok(flip.__cls.has("mb-rcard"), "④本轮新判定命中 mb-rcard");
    assert.ok(!flip.__cls.has("mb-rchip"), "FIX-3：本轮重标者不恢复（新鲜判定优先，不叠两类）");
    assert.strictEqual([...flip.__cls].filter((c) => c.startsWith("mb-")).length, 1, "B2 四类互斥不变");
    cases.push(["FIX-3④ 重标者优先＋四类互斥不叠", true]);
  }
  {
    // ⑤ 真变非浅且无 transition → 保留旧标记＝预期残留（SPEC §3 代价显式断言；
    // apply 路径复现，同构 p-b-chinanews DW 腿。与①桩层机械同构，语义区分靠意图命名，
    // vm 沙箱不硬造动画帧桩——REVIEW F3③）。
    const state = { mode: "dark" };
    const nav = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    const { sandbox } = await runContent(state, [22, 0], [nav]);
    assert.ok(nav.__cls.has("mb-rchip"), "⑤基线：dark 初扫已标");
    nav.__bg = "rgb(30,32,38)"; // 站点真变深底（非动画旧值）
    state.mode = "warm";
    sandbox.__storageChangedCb({ readingMode: { newValue: "warm" } }, "local");
    await new Promise((r) => setImmediate(r));
    assert.ok(nav.__cls.has("mb-rchip"), "FIX-3：真变非浅也保留旧标记＝R11=B 同族可接受残留（显式登记）");
    assert.strictEqual([...nav.__cls].filter((c) => c.startsWith("mb-")).length, 1, "残留仅原类集");
    cases.push(["FIX-3⑤ 真变非浅保留旧标记＝预期残留（apply 路径）", true]);
  }
  {
    // ⑥ isConnected 守卫：clear 后脱离 DOM 的元素不回贴（回贴无视觉意义还持引用）。
    const keep = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    const gone = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], [keep, gone]);
    assert.ok(keep.__cls.has("mb-rchip") && gone.__cls.has("mb-rchip"), "⑥基线：两者初扫均已标");
    keep.__bg = "rgb(35,40,52)"; gone.__bg = "rgb(35,40,52)";
    gone.isConnected = false; // clear 后已脱离 DOM
    const late = (sandbox.__timers || []).filter((t) => t.ms === 2500);
    late[0].fn();
    assert.ok(keep.__cls.has("mb-rchip"), "FIX-3：仍在 DOM→回贴");
    assert.ok(!gone.__cls.has("mb-rchip"), "FIX-3：脱离 DOM→不回贴（isConnected 守卫）");
    cases.push(["FIX-3⑥ isConnected 守卫（脱 DOM 不回贴）", true]);
  }

  // ---------- v1.2.13 R17 未标记浅底面前景反算 hook（SPEC-003 §3／EXEC-003 v1.0 步骤5） ----------
  {
    // ① 未标白底小面×a：dark 扫后获 hook ∧ 无 mb-*（有效底反算；尺寸低于 chip 门槛故不翻底）
    const hookDiv = mkEl({ w: 30, h: 20, hasP: false, text: "浅底小面" });
    const hookA = mkEl({ tag: "A", w: 30, h: 20, hasP: false, text: "链接", bg: "rgba(0,0,0,0)", parent: hookDiv });
    await runContent({ mode: "dark" }, [22, 0], [hookDiv, hookA]);
    assert.ok(hookDiv.__cls.has("mb-rinverse"), "①未标白底小面应获 mb-rinverse");
    assert.ok(hookA.__cls.has("mb-rinverse"), "①浅底面上的链接应获 mb-rinverse（有效底上溯）");
    assert.ok(!hookDiv.__cls.has("mb-rcard") && !hookDiv.__cls.has("mb-rchip"), "①hook 元素不得带标记类");
    cases.push(["R17① 未标浅底面×a 获 hook 且无 mb-*", true]);
  }
  {
    // ② 标记卡内 a 不获 hook（最近非透明底＝卡片深底；类快捷判定与真机 computed 同义）
    const hookCard = mkEl({});
    const cardA = mkEl({ tag: "A", w: 100, h: 20, hasP: false, text: "卡内链接", bg: "rgba(0,0,0,0)", parent: hookCard });
    await runContent({ mode: "dark" }, [22, 0], [hookCard, cardA]);
    assert.ok(hookCard.__cls.has("mb-rcard"), "②基线：卡片已标");
    assert.ok(!cardA.__cls.has("mb-rinverse"), "②标记卡内 a 不获 hook");
    cases.push(["R17② 标记卡内 a 不获 hook", true]);
  }
  {
    // ③（v1.3.0 SPEC-005 §6 方向翻转）类族与四类不共存＋warm 双侧化：低对比前景在 warm 同样反算
    const coexChip = mkEl({ w: 400, h: 49, hasP: false, text: "" });
    const coexHook = mkEl({ w: 30, h: 20, hasP: false, text: "小" });
    await runContent({ mode: "dark" }, [22, 0], [coexChip, coexHook]);
    assert.ok(coexChip.__cls.has("mb-rchip") && !coexChip.__cls.has("mb-rinverse"), "③已标 chip 不得叠显示类族");
    assert.ok(coexHook.__cls.has("mb-rinverse") && !coexHook.__cls.has("mb-rchip"), "③族元素不得带 chip");
    assert.strictEqual([...coexHook.__cls].filter((c) => c.startsWith("mb-")).length, 1, "③族仅一类");
    const warmHook = mkEl({ w: 30, h: 20, hasP: false, text: "小", fg: "rgb(255,255,255)" }); // C4 站点白前景×浅底
    await runContent({ mode: "warm" }, [10, 0], [warmHook]);
    assert.ok(warmHook.__cls.has("mb-rinverse"), "③warm 双侧化（SPEC-003 dark-only 边界点名放宽）：低对比前景应反算（旧码 warm 零 hook→本句翻转红）");
    assert.strictEqual([...warmHook.__cls].filter((c) => c.startsWith("mb-")).length, 1, "③warm 侧族仍仅一类（互斥同律）");
    cases.push(["R17③（翻转）族与四类不共存＋warm 双侧 hook", true]);
  }
  {
    // ④ off 全清含 hook（clearContentCards 名单纳入 mb-rinverse）
    const offHook = mkEl({ w: 30, h: 20, hasP: false, text: "小" });
    offHook.__cls.add("mb-rinverse");
    await runContent({ mode: "off" }, [22, 0], [offHook]);
    assert.strictEqual(offHook.__cls.size, 0, "④off 应清除 mb-rinverse");
    cases.push(["R17④ off 全清含 hook", true]);
  }
  {
    // ⑤a（v1.3.0 SPEC-005 §6 拆分沿 SPEC-004 F1/FIX-5）：底仍浅→回扫后类保留（重派生同档＝幂等）
    const inheritA = mkEl({ w: 30, h: 20, hasP: false, text: "小" });
    const { sandbox: sbA } = await runContent({ mode: "dark" }, [22, 0], [inheritA]);
    assert.ok(inheritA.__cls.has("mb-rinverse"), "⑤a基线：初扫获墨类");
    inheritA.__bg = "rgb(250,250,250)"; // 仍浅（同族微差值）
    const lateA = (sbA.__timers || []).filter((t) => t.ms === 2500);
    lateA[0].fn();
    assert.ok(inheritA.__cls.has("mb-rinverse"), "⑤a仍浅→保留（新鲜判读/重派生同为墨类）");
    assert.strictEqual([...inheritA.__cls].filter((c) => c.startsWith("mb-")).length, 1, "⑤a回贴幂等不叠类");
    cases.push(["R17⑤a 仍浅保留（重派生幂等）", true]);
  }
  {
    // ⑤b（拆分）：底真变深→不再盲回贴，重派生判「浅字×深底」达标＝撤 hook（FIX-5/F2 语义；旧码盲保留→红）
    const inheritB = mkEl({ w: 30, h: 20, hasP: false, text: "小" });
    const { sandbox: sbB } = await runContent({ mode: "dark" }, [22, 0], [inheritB]);
    assert.ok(inheritB.__cls.has("mb-rinverse"), "⑤b基线：初扫获墨类");
    inheritB.__bg = "rgb(35,40,52)"; // 真深底（站点暗色化，非动画旧值）
    const lateB = (sbB.__timers || []).filter((t) => t.ms === 2500);
    lateB[0].fn();
    assert.ok(!famOf(inheritB).length, "⑤b真深底不获/撤 hook（深底×浅前景本就可读，反算多余）");
    assert.strictEqual([...inheritB.__cls].filter((c) => c.startsWith("mb-")).length, 0, "⑤b撤类后零 mb-");
    cases.push(["R17⑤b 真深底撤 hook（FIX-5 重派生，不盲回贴）", true]);
  }
  {
    // ⑥ α opacity<0.3 面不获 hook（通用候选门保持；边界注：v1.3.0 起唯一例外＝R19-MIN include
    //   命中域豁免 opacity 门涂 rchip——见下方 R19 组，豁免只限静态表命中站∧命中选择器，非全局 α 门放开）
    const alphaFace = mkEl({ w: 30, h: 20, hasP: false, text: "小", opacity: "0.2" });
    await runContent({ mode: "dark" }, [22, 0], [alphaFace]);
    assert.ok(!alphaFace.__cls.has("mb-rinverse"), "⑥α 面不获 hook（归 R19；include 例外见 R19 组）");
    cases.push(["R17⑥ α 面不获 hook（R19-MIN include 例外边界注）", true]);
  }

  // ---------- v1.3.0 R17-E1 统一前景保护引擎组（SPEC-005 §1／EXEC-005 步骤3；对 v1.2.13 旧码先红自证） ----------
  // 测试侧独立 WCAG 实现（外部断言，防"自证一致"）：crLocal(色A,色B)
  const crLocal = (a, b) => {
    const L = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const f = (c) => 0.2126 * L(c[0]) + 0.7152 * L(c[1]) + 0.0722 * L(c[2]);
    const [x, y] = f(a) > f(b) ? [f(a), f(b)] : [f(b), f(a)];
    return (x + 0.05) / (y + 0.05);
  };
  const INK = [53, 45, 34], LIT = [230, 232, 238], LKD = [23, 90, 176], LKL = [147, 197, 253];
  {
    // E1 F1 门控（达标零反算反例组）＋F5③ 候选门 innerText 零普查
    const goodEls = [];
    for (let i = 0; i < 150; i++) goodEls.push(mkEl({ w: 30, h: 20, hasP: false, text: "小面", fg: "rgb(51,51,51)" })); // 白底×深字 cr 12.6≥3
    await runContent({ mode: "dark" }, [22, 0], goodEls);
    assert.strictEqual(__probe.inner, 0, "F5③：候选门对 innerText 零读取（旧码每浅底候选一读→红）");
    let famCount = 0;
    for (const e of goodEls) if (famOf(e).length) famCount++;
    assert.strictEqual(famCount, 0, "F1 门控：cr≥3 元素零反算（旧码浅底全量 hook→红）");
    assert.strictEqual(__probe.churn, 0, "F1 反例组类零 churn（旧码＝150×add→红）");
    cases.push(["R17-E1 F1 门控达标零反算＋F5③ innerText 零普查", true]);
  }
  {
    // E2 argmax 三档 fixture（SPEC §1：灰194→7.61 墨／橙→7.15 墨／guest蓝→4.43 浅；就近规则在三样本反向→旧码红）
    assert.ok(Math.abs(crLocal(INK, [194, 194, 194]) - 7.61) < 0.05 && Math.abs(crLocal(LIT, [194, 194, 194]) - 1.45) < 0.05, "外部断言：灰194 墨7.61/浅1.45");
    assert.ok(Math.abs(crLocal(INK, [255, 171, 5]) - 7.15) < 0.05, "外部断言：橙 墨7.15");
    assert.ok(Math.abs(crLocal(LIT, [46, 99, 214]) - 4.43) < 0.05, "外部断言：guest蓝 浅4.43");
    const g194 = mkEl({ w: 30, h: 20, hasP: false, text: "徽章", bg: "rgb(194,194,194)", fg: "rgb(230,232,238)" });
    const orange = mkEl({ w: 30, h: 20, hasP: false, text: "徽章", bg: "rgb(255,171,5)", fg: "rgb(230,232,238)" });
    const guest = mkEl({ w: 30, h: 20, hasP: false, text: "徽章", bg: "rgb(46,99,214)", fg: "rgb(53,45,34)" });
    await runContent({ mode: "dark" }, [22, 0], [g194, orange, guest]);
    assert.ok(g194.__cls.has("mb-rinverse"), "E2灰194→墨类（argmax 7.61；旧码 RGB 和 582 判深＝无 hook→红）");
    assert.ok(orange.__cls.has("mb-rinverse"), "E2橙→墨类（argmax 7.15；旧码判深无 hook→红）");
    assert.ok(guest.__cls.has("mb-rilight"), "E2guest蓝×墨前景→浅类（argmax 4.43；旧码不判浅无 hook→红）");
    cases.push(["R17-E1 argmax 三档 fixture（7.61/7.15/4.43）", true]);
  }
  {
    // E3 链接子集（N1）：红A 深链1.83/浅链2.03 均<3→回落正文 argmax 墨 3.70→.mb-rlink；达标档＝反指链色
    assert.ok(Math.abs(crLocal(LKD, [254, 53, 14]) - 1.83) < 0.05 && Math.abs(crLocal(LKL, [254, 53, 14]) - 2.03) < 0.05 && Math.abs(crLocal(INK, [254, 53, 14]) - 3.7) < 0.05, "外部断言：红A dl1.83/ll2.03/墨3.70（N1 死局＋回落可达）");
    assert.ok(Math.abs(crLocal(LKL, [46, 99, 214]) - 3.01) < 0.05, "外部断言：guest蓝×浅链 3.01（≥3 档）");
    const mkRed = (fg) => {
      const face = mkEl({ w: 30, h: 20, hasP: false, text: "彩底", bg: "rgb(254,53,14)" });
      const link = mkEl({ tag: "A", w: 30, h: 20, hasP: false, text: "链接", bg: "rgba(0,0,0,0)", parent: face, fg });
      return [face, link];
    };
    const [rf1, rl1] = mkRed("rgb(23,90,176)"); // C2 sina warm 主证：#175ab0×红 1.83
    await runContent({ mode: "warm" }, [10, 0], [rf1, rl1]);
    assert.ok(rl1.__cls.has("mb-rlink"), "E3红A链接（warm）→回落墨载类（旧码 warm 零 hook→红）");
    assert.ok(!rl1.__cls.has("mb-rinverse") && !rl1.__cls.has("mb-rilight"), "E3回落载类与档族互斥不叠");
    assert.ok(rf1.__cls.has("mb-rinverse"), "E3红A面本体→墨类（argmax 3.70）");
    const [rf2, rl2] = mkRed("rgb(147,197,253)"); // dark 镜像簇：#93c5fd×红 2.03
    await runContent({ mode: "dark" }, [22, 0], [rf2, rl2]);
    assert.ok(rl2.__cls.has("mb-rlink"), "E3红A链接（dark 镜像）→回落墨载类");
    const whiteLink = mkEl({ tag: "A", w: 30, h: 20, hasP: false, text: "链接", bg: "rgb(255,255,255)", fg: "rgb(147,197,253)" });
    await runContent({ mode: "dark" }, [22, 0], [whiteLink]);
    assert.ok(whiteLink.__cls.has("mb-rinverse") && !whiteLink.__cls.has("mb-rlink"), "E3白底链接→argmax 深链 6.72≥3→反指档（a 变体配链色）");
    const guestLink = mkEl({ tag: "A", w: 30, h: 20, hasP: false, text: "链接", bg: "rgb(46,99,214)", fg: "rgb(23,90,176)" });
    await runContent({ mode: "warm" }, [10, 0], [guestLink]);
    assert.ok(guestLink.__cls.has("mb-rilight"), "E3guest蓝链接→浅链档 ll 3.01≥3→rilight（a 变体 #93c5fd）");
    cases.push(["R17-E1 链接 argmax＋N1 红底回落 rlink（1.83/2.03→3.70）", true]);
  }
  {
    // E4 C4 站点前景×全局底（cream 白字 1.15 设备实证 fixture）
    const title = mkEl({ w: 30, h: 20, hasP: false, text: "标题", bg: "rgb(246,238,220)", fg: "rgb(255,255,255)" });
    const footer = mkEl({ w: 30, h: 20, hasP: false, text: "页脚", bg: "rgb(29,32,40)", fg: "rgb(89,89,89)" });
    await runContent({ mode: "warm" }, [10, 0], [title, footer]);
    assert.ok(title.__cls.has("mb-rinverse"), "E4白字×cream（cr 1.15）→墨类（ink 11.73）");
    assert.ok(footer.__cls.has("mb-rilight"), "E4 #595959×深底（cr 2.32）→浅类（13.29）");
    assert.ok(Math.abs(crLocal([255, 255, 255], [246, 238, 220]) - 1.15) < 0.05 && Math.abs(crLocal([89, 89, 89], [29, 32, 40]) - 2.32) < 0.05, "外部断言：1.15/2.32 与盘上设备实测逐位复现");
    cases.push(["R17-E1 C4 站点前景×全局底双侧 fixture", true]);
  }
  {
    // E5 T1 增量轮尾挥（N2；v1.3.1 SPEC-006 F-1 测试链判据修正＝改类→撤类，PM 点名批准，
    // 仿 R17③ 翻转先例）：class-only 主题翻转后临时撤族类复读站点原前景——cr≥3＝撤类还原，
    // 不再改类强保（v1.3.0 期望 mb-rilight 作废；正确 B-fix 下本组对旧码必红）
    const face = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgb(255,255,255)" });
    const { sandbox } = await runContent({ mode: "dark" }, [22, 0], [face]);
    assert.ok(face.__cls.has("mb-rinverse"), "E5基线：初扫获墨类（白底浅字 1.23）");
    face.__bg = "rgb(24,33,48)"; // 站点 T1 真实主题翻转＝同面 class-only 变色（节点不换，R11=B 增量轮）
    face.__fg = "rgb(230,232,238)"; // 站点浅字×深底 cr≈13.2≥3＝本身可读，保护冗余
    const trigger = mkEl({ w: 10, h: 10, hasP: false, text: "" });
    sandbox.__moCb([{ addedNodes: [trigger], type: "childList" }]);
    const ts = sandbox.__timers || []; sandbox.__timers = [];
    ts.filter((x) => x.ms === 300).forEach((x) => x.fn()); // 只 flush 增量防抖，隔离 2.5s 全量回扫
    assert.strictEqual(famOf(face).length, 0, "N2尾挥（v1.3.1 撤类）：增量轮尾挥复读站点浅字×深底 cr≈13.2≥3→撤类还原站点前景（v1.3.0 改类语义作废；旧码无 null 分支→红）");
    assert.strictEqual([...face.__cls].filter((c) => c.startsWith("mb-")).length, 0, "E5撤类后零 mb-");
    cases.push(["R17-E1 T1 增量轮尾挥（v1.3.1 站点前景达标＝撤类还原）", true]);
  }
  {
    // E6 R19-MIN 静态规则表：include 命中强制 rchip（豁免 opacity 门∧尺寸豁免）；display:none／B4 表单永不涂／非命中站零影响
    const wise = mkEl({ w: 30, h: 20, hasP: false, text: "弹层选项", opacity: "0" });
    wise.__cls.add("wise-dislike");
    await runContent({ mode: "dark" }, [22, 0], [wise], { hostname: "www.baidu.com" });
    assert.ok(wise.__cls.has("mb-rchip"), "R19-MIN：baidu div.wise-dislike opacity:0 即涂 rchip（豁免 opacity 门；旧码无规则层→红）");
    assert.strictEqual([...wise.__cls].filter((c) => c.startsWith("mb-")).length, 1, "R19-MIN 走既有 rchip 不叠第五类");
    const hidden = mkEl({ w: 30, h: 20, hasP: false, text: "弹层", disp: "none" });
    hidden.__cls.add("wise-dislike");
    await runContent({ mode: "dark" }, [22, 0], [hidden], { hostname: "www.baidu.com" });
    assert.ok(!hidden.__cls.has("mb-rchip"), "R19-MIN：display:none 不豁免");
    const ghostBtn = mkEl({ tag: "BUTTON", w: 120, h: 32, hasP: false, text: "", bg: "rgb(232,237,245)" });
    ghostBtn.__cls.add("ghost");
    const gchip = mkEl({ w: 30, h: 20, hasP: false, text: "游客牌" });
    gchip.__cls.add("guest-chip");
    await runContent({ mode: "dark" }, [22, 0], [ghostBtn, gchip], { hostname: "www.jzzglod.site" });
    assert.ok(!ghostBtn.__cls.has("mb-rchip"), "R19-MIN 不豁免 B4 表单标签永不涂底（button 命中→不涂）");
    assert.ok(gchip.__cls.has("mb-rchip"), "R19-MIN：jzzglod .guest-chip 命中涂 rchip（尺寸门槛豁免）");
    const offSite = mkEl({ w: 30, h: 20, hasP: false, text: "弹层", opacity: "0" });
    offSite.__cls.add("wise-dislike");
    await runContent({ mode: "dark" }, [22, 0], [offSite]); // 无 location 桩＝非命中站
    assert.ok(!offSite.__cls.has("mb-rchip"), "R19-MIN：非命中站零影响（include 强制涂底不外溢；白底浅字获引擎族类属 R17-E1 本分，非规则表效果）");
    assert.ok(!offSite.__cls.has("mb-rinverse") && !offSite.__cls.has("mb-rilight"), "非命中站 α 面（opacity 0）引擎亦不动作（⑥口径一致）");
    cases.push(["R19-MIN include 语义四断言", true]);
  }
  {
    // v1.3.3（round20 百度搜索页）：formSelectors＝B4 唯一开口（逐选择器审靶）。先红自证：
    // v1.3.2 码 applySiteRules 仅遍历 includeSelectors 且恒跳 BUTTON→本组按键断言必红。
    const bchip = mkEl({ tag: "BUTTON", w: 185, h: 40, hasP: false, text: "文字朗读器", bg: "rgb(245,246,250)" });
    bchip.__cls.add("sc-sublink");
    bchip.__cls.add("button_6HzAc"); // 实测复合类串（churn 噪声类，验证 .sc-sublink 单类命中即涂）
    await runContent({ mode: "dark" }, [22, 0], [bchip], { hostname: "www.baidu.com" });
    assert.ok(bchip.__cls.has("mb-rchip"), "v1.3.3：www.baidu.com button.sc-sublink 显式登记→涂 rchip（v1.3.2 B4 恒跳→红）");
    assert.strictEqual([...bchip.__cls].filter((c) => c.startsWith("mb-")).length, 1, "v1.3.3 走既有 rchip 不叠第五类");
    const mchip = mkEl({ tag: "BUTTON", w: 185, h: 40, hasP: false, text: "文字朗读器", bg: "rgb(245,246,250)" });
    mchip.__cls.add("sc-sublink");
    await runContent({ mode: "warm" }, [10, 0], [mchip], { hostname: "m.baidu.com" });
    assert.ok(mchip.__cls.has("mb-rchip"), "v1.3.3：m.baidu.com 独立条目（siteRules endsWith 不跨 host；warm 侧同涂）");
    const otherHost = mkEl({ tag: "BUTTON", w: 185, h: 40, hasP: false, text: "文字朗读器", bg: "rgb(245,246,250)" });
    otherHost.__cls.add("sc-sublink");
    await runContent({ mode: "dark" }, [22, 0], [otherHost], { hostname: "www.example.com" });
    assert.ok(!otherHost.__cls.has("mb-rchip"), "v1.3.3：非命中站零影响（formSelectors 不外溢）");
    const otherCls = mkEl({ tag: "BUTTON", w: 185, h: 40, hasP: false, text: "其它按钮", bg: "rgb(245,246,250)" });
    otherCls.__cls.add("some-other-btn");
    await runContent({ mode: "dark" }, [22, 0], [otherCls], { hostname: "www.baidu.com" });
    assert.ok(!otherCls.__cls.has("mb-rchip"), "v1.3.3：命中站未登记按钮仍守 B4（开口只到 sc-sublink）");
    const stale = mkEl({ tag: "BUTTON", w: 185, h: 40, hasP: false, text: "文字朗读器", bg: "rgb(245,246,250)" });
    stale.__cls.add("mb-rchip"); // 上一模式残留（off 前）
    await runContent({ mode: "off" }, [22, 0], [stale], { hostname: "www.baidu.com" });
    assert.ok(!stale.__cls.has("mb-rchip"), "v1.3.3：off 全清覆盖 formSelectors 涂出的按钮（clearContentCards 同源）");
    cases.push(["v1.3.3 formSelectors 表单开口五断言（含站隔离/选择器最小集/off 全清）", true]);
  }
  {
    // v1.3.3b（设备补测 2026-12-03）：surfaceSelectors＝白色由 ::before 伪元素绘制的审靶面
    // （百度 #page/.se-page-bd 的 20px 全宽白条；知乎 button.ContentItem-more 的"阅读全文"白渐变）。
    // 先红自证：v1.3.3 码无 surfaceSelectors 路径→本组必红。处理＝标 mb-rsurf，CSS 压伪元素层。
    const pg = mkEl({ id: "page", w: 400, h: 900, hasP: false, text: "", bg: "rgba(0,0,0,0)" });
    pg.__cls.add("search-page");
    const bd = mkEl({ w: 400, h: 900, hasP: false, text: "", bg: "rgb(35,40,52)" });
    bd.__cls.add("se-page-bd");
    await runContent({ mode: "dark" }, [22, 0], [pg, bd], { hostname: "www.baidu.com" });
    assert.ok(pg.__cls.has("mb-rsurf"), "v1.3.3b：www #page.search-page 标 mb-rsurf（伪元素白条，v1.3.3 旧码必红）");
    assert.ok(bd.__cls.has("mb-rsurf"), "v1.3.3b：.se-page-bd 同标（20px 白条伪元素）");
    assert.strictEqual([...pg.__cls].filter((c) => c.startsWith("mb-")).length, 1, "v1.3.3b：不叠第二类");
    const rmb = mkEl({ tag: "BUTTON", w: 92, h: 25, hasP: false, text: "阅读全文", bg: "rgb(255,255,255)" });
    rmb.__cls.add("ContentItem-more");
    await runContent({ mode: "warm" }, [10, 0], [rmb], { hostname: "www.zhihu.com" });
    assert.ok(rmb.__cls.has("mb-rsurf"), "v1.3.3b：zhihu button.ContentItem-more 标 mb-rsurf（warm 侧可达）");
    const other = mkEl({ id: "page", w: 400, h: 900, hasP: false, text: "", bg: "rgba(0,0,0,0)" });
    other.__cls.add("search-page");
    await runContent({ mode: "dark" }, [22, 0], [other], { hostname: "www.example.com" });
    assert.ok(!other.__cls.has("mb-rsurf"), "v1.3.3b：非命中站零影响（surfaceSelectors 不外溢）");
    const stale2 = mkEl({ id: "page", w: 400, h: 900, hasP: false, text: "", bg: "rgba(0,0,0,0)" });
    stale2.__cls.add("search-page");
    stale2.__cls.add("mb-rsurf");
    await runContent({ mode: "off" }, [22, 0], [stale2], { hostname: "www.baidu.com" });
    assert.ok(!stale2.__cls.has("mb-rsurf"), "v1.3.3b：off 全清覆盖 mb-rsurf（clearContentCards 同源）");
    cases.push(["v1.3.3b surfaceSelectors 伪元素白面层六断言（含站隔离/不叠类/off 全清/warm 侧）", true]);
  }

  // ---------- v1.3.1 SPEC-006 修复轮新断言组（EXEC-006 v1.1 步骤2；对 v1.3.0 旧码先红自证） ----------
  {
    // G-A（Finding A）：祖先 walk 遇图底（gradient/url）＝遮断不动作（与自身层 content.js:174-177 同律）。
    // 旧码 classifyBg 因图底返 null 被当透明继续上溯→取深祖 #1d2028→#333×深祖 cr≈1.28<3→误给
    // mb-rilight（浅字压实际白渐变面 cr≈1.2＝新造低对比）→本组对旧码必红。透明祖先仍正常上溯
    // （回归守护：白祖×浅字→墨类，新旧同绿——遮断不得扩大到透明层）。
    const gp = mkEl({ w: 600, h: 600, hasP: false, text: "", bg: "rgb(29,32,40)" });
    const pg = mkEl({ w: 30, h: 20, hasP: false, text: "", bg: "rgba(0,0,0,0)", bgi: "linear-gradient(180deg, rgb(255,255,255), rgb(246,247,250))", parent: gp });
    const eg = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgba(0,0,0,0)", fg: "rgb(51,51,51)", parent: pg });
    const pu = mkEl({ w: 30, h: 20, hasP: false, text: "", bg: "rgba(0,0,0,0)", bgi: "url(top.png)", parent: gp });
    const eu = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgba(0,0,0,0)", fg: "rgb(51,51,51)", parent: pu });
    const gw = mkEl({ w: 30, h: 20, hasP: false, text: "", bg: "rgb(255,255,255)" });
    const ptx = mkEl({ w: 30, h: 20, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: gw });
    const etx = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgba(0,0,0,0)", parent: ptx }); // 默认浅字
    await runContent({ mode: "dark" }, [22, 0], [gp, pg, eg, pu, eu, gw, ptx, etx]);
    assert.ok(!famOf(eg).length, "G-A 渐变祖先遮断：透明面×白渐变父×深祖＝不动作零族（旧码上溯取深祖误给浅类→红）");
    assert.ok(!famOf(eu).length, "G-A url 图底祖先遮断：同律不动作（旧码→红）");
    assert.ok(etx.__cls.has("mb-rinverse"), "G-A 透明祖先正常上溯：白祖×浅字→墨类（回归守护，新旧同绿）");
    cases.push(["SPEC-006-A 祖先图底遮断（gradient/url 停止上溯＋透明上溯回归守护）", true]);
  }
  {
    // G-B（Finding B／Pro F-1 形状 B 钉死）：增量尾挥对「站点原前景在当前底已达标」族面＝撤类还原
    // （与全量 restoreMarks/inverseClassFor 路径对称；旧码 bestClassForBg 恒返一类→remove+add 加回
    // mb-rinverse→红）。F-1 硬条件：非默认站前景 fg:#333（×白底 cr≈12.6≥3；族浅色×白底 1.23<3
    // 保证必进重派生分支）——用默认浅 fg 则 null 支永不达、失判别力。
    const fade = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgb(29,32,40)", fg: "rgb(51,51,51)" });
    const { sandbox: sbG } = await runContent({ mode: "dark" }, [22, 0], [fade]);
    assert.ok(fade.__cls.has("mb-rilight"), "G-B基线：深底×站点 #333（cr≈1.28<3）→浅类（族色×深底 cr≈13.3 达标）");
    fade.__bg = "rgb(255,255,255)"; // 站点 class-only 翻浅底：#333×白 cr≈12.6≥3＝本身可读，保护冗余
    const trig = mkEl({ w: 10, h: 10, hasP: false, text: "" });
    sbG.__moCb([{ addedNodes: [trig], type: "childList" }]);
    const tsG = sbG.__timers || []; sbG.__timers = [];
    tsG.filter((x) => x.ms === 300).forEach((x) => x.fn()); // 复刻 E5 手法：只 flush 300ms 增量防抖
    assert.strictEqual(famOf(fade).length, 0, "G-B 增量撤类：临时 removeFamily 复读站点前景达标→null＝撤类还原（旧码恒返类加回→红）");
    assert.strictEqual([...fade.__cls].filter((c) => c.startsWith("mb-")).length, 0, "G-B 撤类后零 mb-");
    cases.push(["SPEC-006-B 增量尾挥已达标面撤类（F-1 形状 B，与 restore 对称）", true]);
  }

  // ---------- v1.3.2 SPEC-007 修复轮新断言组（EXEC-007 v1.1 步骤3/6；对 v1.3.1 旧码先红自证） ----------
  {
    // H1（②＋⑤，C2 sina header override 面）：链 a.hd_tit_a→h2.hd_tit_l→header.hd_s1（opaque 红
    // rgb(254,53,14)＋url 装饰图，设备实证 c2-sina-chain.json）。v1.3.1 旧码＝Finding A 遮断→
    // inverseClassFor null→链接零族类（必红）；新码＝轮初 bgOverrideMap 命中红底→链色 #175ab0×红
    // 1.83<3∧双链档 <3→N1 回落墨载类 mb-rlink（3.70）。⑤时序守护＝首轮全量即生效：断言读取前
    // 零 flush（2.5s 回扫未跑）——模块级一建/并入 applySiteRules 的时序错在本组直接零族类必红。
    assert.ok(Math.abs(crLocal(INK, [254, 53, 14]) - 3.7) < 0.05, "外部断言：墨×红 3.70（与 E3/设备值全等）");
    const hdH1 = mkEl({ tag: "HEADER", w: 400, h: 88, hasP: false, text: "", bg: "rgb(254,53,14)", bgi: "url(header_bg.png)", fg: "rgb(53,45,34)" });
    hdH1.__cls.add("hd_s1");
    const h2H1 = mkEl({ tag: "H2", w: 200, h: 40, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: hdH1, fg: "rgb(53,45,34)" });
    h2H1.__cls.add("hd_tit_l");
    const aH1 = mkEl({ tag: "A", w: 120, h: 40, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: h2H1, fg: "rgb(23,90,176)" });
    aH1.__cls.add("hd_tit_a");
    const { sandbox: sbH1 } = await runContent({ mode: "warm" }, [10, 0], [hdH1, h2H1, aH1], { hostname: "news.sina.cn" });
    assert.strictEqual(sbH1.__mbReadingScanStats.rounds, 1, "H1⑤：读数窗＝初扫全量（2.5s 回扫未 flush）");
    assert.ok(aH1.__cls.has("mb-rlink"), "H1① override 面链接首轮即反算→mb-rlink（旧码遮断不动作→红；时序错→零族类→红）");
    assert.ok(!aH1.__cls.has("mb-rinverse") && !aH1.__cls.has("mb-rilight"), "H1 族内互斥不叠（B2 同律）");
    assert.ok(!famOf(hdH1).length && !famOf(h2H1).length, "H1 原生达标面（墨 3.70≥3）不反算（F1 门控不放宽；红底 override 生效的直接反证面）");
    cases.push(["v1.3.2-H1 C2 sina header override 反算＋首轮全量即生效（①+⑤）", true]);
  }
  {
    // H2（②，C2 sina section override 面）：x1-sina-dark.json worst[1–5]＝span.topnav_s×5
    // （bgEl＝section#j_comment_nav1，bg 红＋bgImg:true，#93c5fd×红 2.03）。旧码＝section url 面
    // 遮断→零族类（必红）；新码＝override→span（非 A）argmax 墨 3.70→mb-rinverse；面内 a→N1→mb-rlink；
    // section 本体浅字×红 2.99<3→墨类（F1 门控同律）。
    const secH2 = mkEl({ tag: "SECTION", id: "j_comment_nav1", w: 400, h: 44, hasP: false, text: "", bg: "rgb(254,53,14)", bgi: "url(navgif.png)" });
    const tnav = mkEl({ tag: "SPAN", w: 56, h: 24, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: secH2, fg: "rgb(147,197,253)" });
    tnav.__cls.add("topnav_s");
    const secA = mkEl({ tag: "A", w: 50, h: 24, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: tnav, fg: "rgb(147,197,253)" });
    await runContent({ mode: "dark" }, [22, 0], [secH2, tnav, secA], { hostname: "news.sina.cn" });
    assert.ok(secH2.__cls.has("mb-rinverse"), "H2② section 本体（浅字 2.99<3）override 取值后反算→墨类（旧码遮断→红）");
    assert.ok(tnav.__cls.has("mb-rinverse"), "H2② span.topnav_s（#93c5fd×红 2.03<3）argmax 墨 3.70→mb-rinverse（旧码→红）");
    assert.ok(secA.__cls.has("mb-rlink"), "H2② section 内 a（双链档 1.83/2.03 均<3）N1 回落→mb-rlink（旧码→红）");
    assert.ok(!tnav.__cls.has("mb-rchip") && !tnav.__cls.has("mb-rcard"), "H2 反算不改涂底面（marking 通路零波及）");
    cases.push(["v1.3.2-H2 C2 sina section override 反算（②）", true]);
  }
  {
    // H3（④，守护性夹具）：override 面 backgroundColor 半透（a=0.5<1）→收集判据不入 map→
    // 图底遮断维持（新旧同绿——防"override 泛化到半透面"的实现缺陷；该类面合成不可信＝F4② 同律）。
    const hdH3 = mkEl({ tag: "HEADER", w: 400, h: 88, hasP: false, text: "", bg: "rgba(254,53,14,0.5)", bgi: "url(header_bg.png)", fg: "rgb(53,45,34)" });
    hdH3.__cls.add("hd_s1");
    const kidH3 = mkEl({ w: 120, h: 30, hasP: false, text: "", bg: "rgba(0,0,0,0)", parent: hdH3, fg: "rgb(230,232,238)" });
    await runContent({ mode: "warm" }, [10, 0], [hdH3, kidH3], { hostname: "news.sina.cn" });
    assert.ok(!famOf(hdH3).length && !famOf(kidH3).length, "H3④ override 面透明底不入 map→遮断保留（误入→反算误涂→红）");
    assert.ok(!hdH3.__cls.has("mb-rchip") && !kidH3.__cls.has("mb-rchip"), "H3 遮断面不涂底（红底半透非 isLightSurface，扩展零动作）");
    cases.push(["v1.3.2-H3 override transparent 仍遮断（④守护）", true]);
  }
  {
    // H4（〔T〕③/F-α 夹具，Pro 实算）：bestClassForBg:278 与 inverseClassFor:241 合成同律——
    // rgba(255,255,255,0.25)×rgb(24,33,48)：原始 cr16.17≥3（旧码误撤类→断言 mb-rilight 必红）；
    // 合成 [81.75,88.5,102.75] cr2.27<3（新码不撤→argmax 浅 13.20>墨 1.19→mb-rilight）。
    // 通路＝增量尾挥（复刻 E5/G-B 只 flush 300ms 防抖）；预置类失效态：白底浅字→墨类基线。
    assert.ok(Math.abs(crLocal([255, 255, 255], [24, 33, 48]) - 16.17) < 0.05 && Math.abs(crLocal([81.75, 88.5, 102.75], [24, 33, 48]) - 2.27) < 0.05 && crLocal([255, 255, 255], [24, 33, 48]) >= 3 && crLocal([81.75, 88.5, 102.75], [24, 33, 48]) < 3, "外部断言：半透 fg 判别对 原始 16.17≥3∧合成 2.27<3");
    const faceF = mkEl({ w: 30, h: 20, hasP: false, text: "小面", bg: "rgb(255,255,255)" }); // 默认浅字×白底 1.23→墨类
    const { sandbox: sbF } = await runContent({ mode: "dark" }, [22, 0], [faceF]);
    assert.ok(faceF.__cls.has("mb-rinverse"), "H4 基线：初扫白底浅字→墨类");
    faceF.__bg = "rgb(24,33,48)"; // 站点深底化（class-only，节点不换）
    faceF.__fg = "rgba(255,255,255,0.25)"; // 站点原前景＝半透白（原始亮度高、合成后 2.27<3）
    const trigF = mkEl({ w: 10, h: 10, hasP: false, text: "" });
    sbF.__moCb([{ addedNodes: [trigF], type: "childList" }]);
    const tsF = sbF.__timers || []; sbF.__timers = [];
    tsF.filter((x) => x.ms === 300).forEach((x) => x.fn()); // 复刻 E5 手法：只 flush 增量防抖
    assert.ok(faceF.__cls.has("mb-rilight") && !faceF.__cls.has("mb-rinverse"), "H4 F-α：增量尾挥复读半透 fg 合成 2.27<3＝不撤→argmax 浅类（旧码原始 16.17≥3 误撤→零族类→红）");
    assert.strictEqual([...faceF.__cls].filter((c) => c.startsWith("mb-")).length, 1, "H4 重派生后族内仍仅一类");
    cases.push(["v1.3.2-H4 F-α 半透 fg 撤类复读合成对齐（:278↔:241 同律）", true]);
  }

  console.log("== content/background 断言 ==");
  for (const [label] of cases) console.log(`[PASS] ${label}`);
  console.log(`== ${cases.length} 组断言全部通过 ==`);
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });

(() => {
  "use strict";

  const root = document.documentElement;
  if (root.hasAttribute("data-mb-reading-ready")) {
    return;
  }
  root.setAttribute("data-mb-reading-ready", "true");

  // P1-1.2：toMinutes/effectiveMode/DEFAULT_SCHEDULE 由 shared.js 提供
  // （manifest content_scripts 首位加载，isolated world 全局共享）

  // v1.2.7（R9）：扫描轮次计时埋点——只观测，不改任何标记行为；读数走
  // content world 全局 __mbReadingScanStats（CDP evaluate 即得）。双注入时
  // 上方守卫先 return，且此处保留既有对象继续累计，不重置。
  const stats = (globalThis.__mbReadingScanStats = globalThis.__mbReadingScanStats ||
    { rounds: 0, rescanRounds: 0, lastMs: 0, maxMs: 0, incrementalRounds: 0, fallbackFullRescans: 0,
      paintProbes: 0, paintFlips: 0, paintUnknown: 0,
      rechecks: 0, recheckDrops: 0, deferredRechecks: 0, deferredDrops: 0 }); // v1.3.10（B）：绘制底探测累计读数；v1.3.14（轮29）：迁移窗复核计数/封顶丢弃＋迟到复扫计数（CDP evaluate 即得）
  stats.paintProbes = stats.paintProbes || 0; stats.paintFlips = stats.paintFlips || 0; stats.paintUnknown = stats.paintUnknown || 0; stats.rechecks = stats.rechecks || 0; stats.recheckDrops = stats.recheckDrops || 0; stats.deferredRechecks = stats.deferredRechecks || 0; stats.deferredDrops = stats.deferredDrops || 0; // 双注入保留旧对象防御
  const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
  function scan(mode, isRescan, scope) {
    const t0 = nowMs();
    try { markContentCards(mode, scope); } catch { /* 识别失败不影响基础主题 */ }
    const dt = Math.round(nowMs() - t0);
    stats.rounds++;
    if (isRescan) stats.rescanRounds++;
    if (scope) stats.incrementalRounds++;
    stats.lastMs = dt;
    if (dt > stats.maxMs) stats.maxMs = dt;
  }

  function apply(mode) {
    if (mode === "warm" || mode === "dark") {
      root.setAttribute("data-mb-reading-mode", mode);
      scan(mode, false);
    } else {
      root.removeAttribute("data-mb-reading-mode");
      try { clearContentCards(); } catch { /* 同上 */ }
    }
  }

  // v1.2.1：识别“正文级容器”（移动端站点常把正文放 div 卡片而非 main/article）。
  // 判据：块级可见、宽度≥视口35%、含块级文字标签、文本量≥80、背景为浅色、非 fixed。
  // 只给命中的容器加类，由 reading.css 成对改背景+文字色；input/button/canvas/svg 不在改色范围。
  // v1.2.2：浅色底判定统一为 isLightOpaque（补上 alpha≥0.5，半透明白纱不再误判成卡片）；
  // 另把其余自带浅色底的可见块（标签条/工具条/胶囊等 UI 壳）标 .mb-rchip 一并成对改色。
  function isLightOpaque(cs) {
    const m = cs.backgroundColor.match(/[\d.]+/g);
    if (!m || m.length < 3) {
      return false;
    }
    const alpha = m.length === 4 ? Number(m[3]) : 1;
    return alpha >= 0.5 && Number(m[0]) + Number(m[1]) + Number(m[2]) > 600;
  }

  // v1.2.4：分隔符的主流形态是 border 而非背景条（li{border-bottom:1px solid #fff} 等），
  // v1.2.3 只查 backgroundColor 所以"每个网站的分隔符"全漏。补：浅色不透明色值判断＋四边检查。
  function isLightColor(rgbStr) {
    const m = (rgbStr || "").match(/[\d.]+/g);
    if (!m || m.length < 3) {
      return false;
    }
    const alpha = m.length >= 4 ? Number(m[3]) : 1;
    return alpha >= 0.5 && Number(m[0]) + Number(m[1]) + Number(m[2]) > 600;
  }

  function lightBorderSide(cs) {
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const w = parseFloat(cs["border" + side + "Width"]) || 0;
      if (w >= 1 && w <= 3 && isLightColor(cs["border" + side + "Color"])) {
        return true;
      }
    }
    return false;
  }

  // v1.2.4：渐变浅底（backgroundColor 透明 + background-image 含浅色 linear-gradient）
  // 会躲过 isLightOpaque：深色模式下面板化深色、该块视觉仍是白纸＋继承来的浅色字＝不可读。
  // 判为浅色面，交给卡片/chip 成对改色（不透明背景色直接盖掉渐变）。
  function isLightSurface(cs) {
    if (isLightOpaque(cs)) {
      return true;
    }
    const bgImg = cs.backgroundImage || "";
    if (!bgImg.includes("gradient")) {
      return false;
    }
    return (bgImg.match(/rgba?\([^)]*\)/g) || []).some(isLightColor);
  }

  // v1.3.0（R17-E1／SPEC-005 §1）：显示类族＝统一前景保护引擎承载（墨/浅/墨链回落/浅链回落）。
  // 非第五标记类、族内互斥不叠、进 clearContentCards＋off 全清名单＋快照（B2 口径见 docs04）。
  const DISPLAY_CLASSES = ["mb-rinverse", "mb-rilight", "mb-rlink", "mb-rllink"];
  const ALL_MB_CLASSES = ["mb-rcard", "mb-rchip", "mb-rdiv", "mb-rborder", "mb-rsurf", ...DISPLAY_CLASSES];
  const MB_SELECTOR = ALL_MB_CLASSES.map((c) => "." + c).join(", ");
  const FAMILY_SELECTOR = DISPLAY_CLASSES.map((c) => "." + c).join(", ");
  function clearContentCards() {
    for (const el of root.querySelectorAll(MB_SELECTOR)) {
      el.classList.remove(...ALL_MB_CLASSES);
    }
  }

  // ---------- v1.3.0（R17-E1／SPEC-005 §1）统一前景保护层引擎 helpers ----------
  // WCAG 相对亮度/对比度机械实算（与审查 fixture 件 .automation\logs\v1.3.0\fixture-check.txt 同式）。
  // 单源红线（SPEC-005 §5／F6）：isLightOpaque/isLightColor/isLightSurface 函数体零改动；本块＝
  // luminanceTier/classifyBg（重构后只喂 hook 候选 gate）/effectiveBgOf/inverseClassFor，不喂 marking。
  function srgbLin(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function lumOf(c) {
    return 0.2126 * srgbLin(c[0]) + 0.7152 * srgbLin(c[1]) + 0.0722 * srgbLin(c[2]);
  }
  function crLum(a, b) {
    const hi = a > b ? a : b;
    const lo = a > b ? b : a;
    return (hi + 0.05) / (lo + 0.05);
  }
  // rgb()/rgba() 解析；非十进制串（oklch 等，docs05-2.7 逃逸面）→ null＝保守不动作（不可证伪登记）。
  function parseRgb(str) {
    const m = (str || "").match(/[\d.]+/g);
    if (!m || m.length < 3) {
      return null;
    }
    const r = Number(m[0]);
    const g = Number(m[1]);
    const b = Number(m[2]);
    if (!(r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255)) {
      return null;
    }
    const a = m.length >= 4 ? Number(m[3]) : 1;
    return [r, g, b, a >= 0 && a <= 1 ? a : 1];
  }
  function composeOver(fg, bg) { // 单层 alpha 合成（F4②口径：只合成自身层，不做半透祖先全链）
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
  }
  // 前景调色板四值（零新色，全既有：SPEC-003 复用先例＋reading.css 现值）
  const FG_INK = [53, 45, 34];        // #352d22 墨
  const FG_LIGHT = [230, 232, 238];   // #e6e8ee 浅
  const FG_LINK_D = [23, 90, 176];    // #175ab0 深链
  const FG_LINK_L = [147, 197, 253];  // #93c5fd 浅链
  const LUM = { ink: lumOf(FG_INK), light: lumOf(FG_LIGHT), dl: lumOf(FG_LINK_D), ll: lumOf(FG_LINK_L) };
  const MODE_GLOBAL_BG = { dark: [29, 32, 40], warm: [246, 238, 220] }; // reading.css R1/R2 全局底
  const MODE_MARK_BG = { dark: [35, 40, 52], warm: [241, 231, 207] };   // R4/R5 标记翻底后底色
  // 明度分档（WCAG 相对亮度，light 界＝lum≥0.5；替代 isLightSurface 的 RGB 和>600 感知盲区——
  // 灰194 sum582/橙 sum431 实际 lum 0.54/0.50 偏浅，C3 旗舰样本即此）。只喂 hook gate（F6）。
  function luminanceTier(cs) {
    const p = parseRgb(cs.backgroundColor);
    if (!p || p[3] < 0.5) {
      return null;
    }
    return lumOf(p) >= 0.5 ? "light" : "dark";
  }
  // 底分类（v1.3.0 重构，classifyBg 名字保留、语义改＝"本层可判定的不透明底色"）：
  // 返回 [r,g,b]＝可用底；null＝本层不可判（半透/图底/解析不出），由调用方上溯或放弃。
  // 图底（gradient/url）与前景 oklch 系解析失败同入"保守不动作"不可证伪集（SPEC-003 §3d 同族）。
  function classifyBg(cs) {
    const bgImg = cs.backgroundImage || "";
    if (bgImg.includes("gradient") || bgImg.includes("url(")) {
      return null;
    }
    if (!luminanceTier(cs)) {
      return null; // 半透/解析失败层＝不可判（tier 非 null ⇔ alpha≥0.5∧rgb 可解）
    }
    const p = parseRgb(cs.backgroundColor);
    return [p[0], p[1], p[2]];
  }
  // 有效底（v1.3.0）：自身不透明可判底＝直用（cheap pre-gate 快路，F5①零 gCS 增量）；否则文档序
  // 缓存上溯至最近可判底（标记层按翻底色计；到顶＝全局底 R1/R2）；F4② 只合成自身半透层。
  function effectiveBgOf(el, cs, mode) {
    const lay = classifyBg(cs);
    if (lay) {
      return lay;
    }
    if (bgOverrideMap && bgOverrideMap.has(el)) {
      return bgOverrideMap.get(el); // v1.3.2（SPEC-007）：自身层命中审靶 override 面＝用其 opaque 底（bypass 本层图底遮断；map 只收 [3]≥1，透明不入）
    }
    const bgImg = cs.backgroundImage || "";
    if (bgImg.includes("gradient") || bgImg.includes("url(")) {
      return null; // 图底遮断判定＝不动作（祖先底被本层盖住，合成不可信）
    }
    const own = parseRgb(cs.backgroundColor);
    const path = [];
    let node = el.parentElement;
    let base = null;
    while (node) {
      if (node.classList && (node.classList.contains("mb-rcard") || node.classList.contains("mb-rchip") || node.classList.contains("mb-rdiv"))) {
        base = MODE_MARK_BG[mode] || MODE_MARK_BG.dark; // 标记层已由 R4/R5 翻底
        break;
      }
      if (bgEffMap && bgEffMap.has(node)) {
        base = bgEffMap.get(node);
        break;
      }
      let cs2;
      try {
        cs2 = getComputedStyle(node);
      } catch {
        base = null;
        break;
      }
      const lay2 = classifyBg(cs2);
      if (lay2) {
        base = lay2;
        break;
      }
      // v1.3.2（SPEC-007 §2／C2 sina）：祖先命中审靶 override 面＝以其 opaque 底为有效底（bypass 图底
      // 遮断，只介入"原遮断 null"分支；map 空先短路，非命中站零额外成本）。path 未含本节点＝不进
      // bgEffMap 缓存，但命中 path 的中间透明层已在本轮以红底摊还（兄弟 O(1) 复用）。
      if (bgOverrideMap && bgOverrideMap.has(node)) {
        base = bgOverrideMap.get(node);
        break;
      }
      // v1.3.1（SPEC-006 Finding A／EXEC-006 步骤3）：祖先层遇图底（gradient/url）即遮断，与自身层
      // 图底判定同款同律——classifyBg 因图底返 null 不得当透明跳过（上溯取更高祖先/全局底＝给深字
      // 压未标浅渐变面误涂浅类，新造低对比；v1.2.13 gradient 保守语义在本批丢失，本轮恢复）。
      // 此处 break 时 base=null∧node 仍真值 → 不落"到顶＝全局底"兜底；path 未 push → 被遮断祖先
      // 不进 bgEffMap 缓存（null 语义不摊给兄弟）。透明层（a≈0 ∧ 无图底）仍继续正常上溯。
      const img2 = cs2.backgroundImage || "";
      if (img2.includes("gradient") || img2.includes("url(")) {
        break; // 遮断＝不动作（effectiveBgOf 返 null，候选/尾挥两路同受）
      }
      path.push(node);
      node = node.parentElement;
    }
    if (base === null && !node) {
      base = MODE_GLOBAL_BG[mode] || MODE_GLOBAL_BG.dark; // 上溯到顶：全局底必为 R1/R2 不透明色
    }
    if (bgEffMap && base) {
      for (const n of path) {
        bgEffMap.set(n, base);
      }
    }
    if (base && own && own[3] > 0 && own[3] < 1) {
      return composeOver(own, base);
    }
    return base;
  }
  // ---------- v1.3.10（B／RC-BG-STACK，PROBE-20261206-ui-matrix §4.1）：实际绘制底校验 ----------
  // 病灶：effectiveBgOf 只沿 DOM 祖先走，漏掉兄弟/覆盖层/渐变绘制面（cosc-card-peak 深色渐变、
  //   tooltip、se-page-bd overlay＝P0-1/P0-4/P2-2 共根）。判得浅底时以元素中心 elementsFromPoint
  //   走绘制栈：首个非链层实际铺底元素（opaque rgb，或渐变 stop 数值均值近似）＝绘制底替换祖先判底；
  //   url/不可析渐变＝保守保祖先底＋unknown 登记（不可证伪集同族）。反向（判深绘浅）＝扩展位（D 轮定性）。
  // 预算：仅「自身层不可判∧判得浅底∧视口内」才探测；paintLayers 区域缓存把同覆盖层摊为一次探测；
  //   每轮 PAINT_PROBE_CAP 上限、超限整体退化 v1.3.9 行为；老内核缺 API＝退化。stats 三项累计。
  const PAINT_PROBE_CAP = 64;
  const PAINT_LAYER_CAP = 96;
  function gradientApprox(cs) { // 渐变 stop rgb()/rgba() 数值三元均值；0/＞8/不可析＝null（保守）
    const m = (cs.backgroundImage || "").match(/rgba?\([^)]*\)/g);
    if (!m || !m.length || m.length > 8) {
      return null;
    }
    let r = 0, g = 0, b = 0, n = 0;
    for (const s of m) {
      const p = parseRgb(s);
      if (!p) {
        return null;
      }
      r += p[0]; g += p[1]; b += p[2]; n++;
    }
    return n ? [r / n, g / n, b / n] : null;
  }
  function cachePaint(node, rect, bg) {
    if (!paintLayers || paintLayers.length >= PAINT_LAYER_CAP) {
      return; // 缓存自身封顶＝退化保祖先底（预算守护）
    }
    let r2 = rect;
    if (node && node !== root) {
      try { r2 = node.getBoundingClientRect(); } catch { /* 异常＝用探测者区 */ } // 正/未知命中＝以铺底元素自身区摊化（同覆盖层全簇一次探测）；负缓存 node=null 用探测者区
    }
    paintLayers.push({ node: node || null, x0: r2.left, y0: r2.top,
      x1: r2.left + r2.width, y1: r2.top + r2.height, bg: bg || null });
  }
  function paintVerifyBg(el, cs, base, mode, r) {
    if (!base || (mode !== "dark" && mode !== "warm")) {
      return base; // off/未定＝零成本（apply off 分支本不进标记通路）
    }
    if (lumOf(base) < 0.5) {
      return base; // 判得深底＝不在本失效族（扩展位），零探测
    }
    if (classifyBg(cs)) {
      return base; // 自身层可判＝绘制底即自身，零探测
    }
    if (!paintLayers) {
      paintLayers = [];
    }
    let rect = r;
    if (!rect) {
      try { rect = el.getBoundingClientRect(); } catch { return base; }
    }
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (rect.width < 8 || rect.height < 8 || cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) {
      return base; // 视口外/小碎片＝零探测（保祖先底，登记口径见 round-plan）
    }
    for (const L of paintLayers) {
      if (L.node && !L.node.isConnected) {
        continue; // SPA 换节点＝旧缓存弃（可重探）
      }
      if (cx >= L.x0 && cx <= L.x1 && cy >= L.y0 && cy <= L.y1) {
        return L.bg || base; // bg null＝未知/负缓存区：保祖先底
      }
    }
    if (paintProbes >= PAINT_PROBE_CAP) {
      return base; // 每轮预算到顶＝退化 v1.3.9 行为（stats.paintProbes 可读频度）
    }
    paintProbes++;
    stats.paintProbes++;
    let stack;
    try { stack = document.elementsFromPoint(cx, cy); } catch { return base; } // 老内核缺 API＝整段退化
    if (!stack || !stack.length) {
      return base;
    }
    for (const node of stack) {
      if (!node || node === el || node.contains(el) || el.contains(node)) {
        continue; // 自身链层（祖先/自身/后代）＝往下走
      }
      let cs2;
      try { cs2 = getComputedStyle(node); } catch { continue; }
      if (Number(cs2.opacity) < 0.5) {
        continue; // 淡半透层不算铺底（保守，往下走）
      }
      const lay = classifyBg(cs2);
      if (lay) {
        cachePaint(node, rect, lay);
        if (lumOf(lay) < 0.5) { stats.paintFlips++; }
        return lay;
      }
      const img = cs2.backgroundImage || "";
      if (img.includes("gradient")) {
        const approx = gradientApprox(cs2);
        if (approx) {
          cachePaint(node, rect, approx);
          if (lumOf(approx) < 0.5) { stats.paintFlips++; }
          return approx;
        }
        stats.paintUnknown++;
        cachePaint(node, rect, null);
        return base; // 不可析渐变＝保守保祖先底（不可证伪登记）
      }
      if (img.includes("url(")) {
        stats.paintUnknown++;
        cachePaint(node, rect, null);
        return base; // 图片绘制面＝不可证伪保守位
      }
      // 透明无绘制（包装层）＝往下走
    }
    cachePaint(null, rect, null); // 全栈无绘制面＝负缓存本区（摊同区复查）
    return base;
  }
  // 核心判读（SPEC §1）：给定元素＋当前计算样式 → 应使用的显示类名；null＝不动作。
  // F1 门控：当前前景（半透则合成到有效底）vs 有效底 cr≥3 即跳过；F3：调色板内 argmax 取值
  // （正文 {墨,浅}；链接先 {深链,浅链}，N1 最优仍 <3 回落正文 {墨,浅} 以 rlink/rllink 承载）。
  function inverseClassFor(el, cs, mode, r) {
    const fg = parseRgb(cs.color);
    if (!fg) {
      return null;
    }
    let bg = effectiveBgOf(el, cs, mode);
    if (!bg) {
      return null;
    }
    bg = paintVerifyBg(el, cs, bg, mode, r); // v1.3.10（B/RC-BG-STACK）：判浅底→绘制面校验（判深/自身层可铺＝零探测短路）
    const Lbg = lumOf(bg);
    const Lfg = lumOf(fg[3] >= 1 ? fg : composeOver(fg, bg));
    if (crLum(Lfg, Lbg) >= 3) {
      return null; // 达标即不动（天然覆盖"继承已正确"元素——α-warm 规模闸）
    }
    const cInk = crLum(LUM.ink, Lbg);
    const cLight = crLum(LUM.light, Lbg);
    if (el.tagName === "A") {
      const cDl = crLum(LUM.dl, Lbg);
      const cLl = crLum(LUM.ll, Lbg);
      if (Math.max(cDl, cLl) >= 3) {
        return cDl >= cLl ? "mb-rinverse" : "mb-rilight"; // a 变体在 CSS 侧按档配链色
      }
      return cInk >= cLight ? "mb-rlink" : "mb-rllink"; // N1 回落（红A 墨 3.70／红B 墨 3.63 可达）
    }
    return cInk >= cLight ? "mb-rinverse" : "mb-rilight";
  }
  // 尾挥辅助：族类→调色板前景映射（与 reading.css 规则镜像；a 变体按档）。带类元素的实际渲染
  // 前景即此值（!important 压过站点色），尾挥据此判"保护是否仍有效"。
  function familyFg(el, cls) {
    const isA = el.tagName === "A";
    if (cls === "mb-rinverse") return isA ? FG_LINK_D : FG_INK;
    if (cls === "mb-rilight") return isA ? FG_LINK_L : FG_LIGHT;
    if (cls === "mb-rlink") return FG_INK;
    if (cls === "mb-rllink") return FG_LIGHT;
    return null;
  }
  // 按底重派生类（argmax 律与 inverseClassFor 同）。v1.3.1（SPEC-006 Finding B／Pro F-1 形状 B 钉死）：
  // 补 null 分支与 inverseClassFor/restoreMarks 对称——带族类元素 gCS color＝族色（!important 压过站点色），
  // 站点原前景不可直读，必须先临时 removeFamily 再同步 gCS 复读 color：cr≥3＝站点前景本身达标 →
  // 返 null＝撤类还原（增量路径不再永不撤类）；否则落回原 argmax 体由调用点加回。复读抛错/前景
  // 解析失败＝落回 argmax（宁漏撤不错撤，安全单侧）；站点 transition:color 下复读≈撤类前族色 →
  // 落回重加＝过渡只造成漏撤（等价旧行为），永不错误撤类。临时撤/重加仅 classList，不触
  // childList MO（B5 自激红线保持）。调用点唯一（tailSweepHooks 类失效分支，Pro 审查 verified）。
  function bestClassForBg(el, bg) {
    removeFamily(el);
    try {
      const fg2 = parseRgb(getComputedStyle(el).color);
      // v1.3.2（SPEC-007 §3／Max F-α）：半透前景先合成当前有效底再判——与 inverseClassFor:241 逐字
      // 同律（composeOver F4② 单层合成）。旧读法用原始 rgb 亮度，半透白字（原始 cr16.17≥3∧合成
      // 2.27<3）会被误判达标撤类；复读抛错/解析失败仍落回 argmax＝异常单侧安全不变。
      if (fg2 && crLum(lumOf(fg2[3] >= 1 ? fg2 : composeOver(fg2, bg)), lumOf(bg)) >= 3) {
        return null; // 站点原前景（半透则合成）在当前有效底已达标＝撤类还原（F1 同律）
      }
    } catch { /* 复读失败＝落回 argmax 重加 */ }
    const Lbg = lumOf(bg);
    const cInk = crLum(LUM.ink, Lbg);
    const cLight = crLum(LUM.light, Lbg);
    if (el.tagName === "A") {
      const cDl = crLum(LUM.dl, Lbg);
      const cLl = crLum(LUM.ll, Lbg);
      if (Math.max(cDl, cLl) >= 3) {
        return cDl >= cLl ? "mb-rinverse" : "mb-rilight";
      }
      return cInk >= cLight ? "mb-rlink" : "mb-rllink";
    }
    return cInk >= cLight ? "mb-rinverse" : "mb-rilight";
  }

  // v1.2.12（FIX-3 先标优先继承，SPEC-002 §3）：warm/dark 全量重建不再 destructive clear→miss。
  // 快照与 clearContentCards 同源 querySelectorAll（不构成扫描面扩张，B6 预算不动）；全量扫描
  // 完成后，对"本轮未被重标且仍在 DOM（isConnected）"的快照元素回贴原类集。本轮重标者以新判定
  // 为准不回贴（B2 四类互斥不叠）；回贴仅回原类集、无新类无第五类。增量路径（scope）零改动
  // （R11=B 本就保留旧标记）；off 全清零触碰（apply 的 off 分支直调 clearContentCards，不进本
  // 函数；clearContentCards 函数体在 v1.2.12–v1.2.13 零改动，v1.3.0 起仅名单扩显示类族、语义不变）。
  // 已知代价（SPEC §3 显式登记）：站点元素真变非浅底时
  // 保留旧标记＝R11=B 同族可接受残留；不得为此开 attributes 监听（docs05-2.8）。
  // v1.3.0（FIX-6／SPEC-005 §1，F4③/P3-3）：显示类族不再"盲回贴原类"——快照存元素＋原类，
  // restore 时按当前 mode 与当前有效底重派生类族（⑤a 仍浅＝重派生同档保留；⑤b 真深底＝撤 hook，
  // FIX-5 有效底复核泛化）；marking 四类照旧直接回贴（FIX-3 语义不变）；dark↔warm 切换＝全量
  // 清空重扫语义不变，回贴天然按新 mode 派生。
  const MARK_CLASSES = ["mb-rcard", "mb-rchip", "mb-rdiv", "mb-rborder"];
  function hasFamClass(el) {
    const c = el.classList;
    for (const d of DISPLAY_CLASSES) {
      if (c.contains(d)) {
        return true;
      }
    }
    return false;
  }
  function snapshotMarks() {
    const list = [];
    for (const el of root.querySelectorAll(MB_SELECTOR)) {
      const kept = [...MARK_CLASSES, ...DISPLAY_CLASSES].filter((c) => el.classList.contains(c));
      if (kept.length) {
        list.push([el, kept]);
      }
    }
    return list;
  }
  function restoreMarks(list, mode) {
    for (const [el, kept] of list) {
      if (!el.isConnected) {
        continue; // clear 后已脱离 DOM：不回贴
      }
      if (MARK_CLASSES.some((c) => el.classList.contains(c)) || hasFamClass(el)) {
        continue; // 本轮已重标/已反算：新鲜判定优先，不叠类
      }
      const marks = kept.filter((c) => MARK_CLASSES.includes(c));
      if (marks.length) {
        el.classList.add(...marks); // marking 四类直接回贴（FIX-3 原语义）
      }
      if ((mode === "dark" || mode === "warm") && kept.some((c) => DISPLAY_CLASSES.includes(c))) {
        let cs;
        try {
          cs = getComputedStyle(el);
        } catch {
          continue;
        }
        const cls = inverseClassFor(el, cs, mode); // FIX-5/FIX-6：回贴前有效底复核，按当前 mode 重派生
        if (cls) {
          el.classList.add(cls);
        }
      }
    }
  }

  function markContentCards(mode, scope) {
    let prevMarks = null;
    if (!scope) {
      prevMarks = snapshotMarks(); // FIX-3：clear 前快照已标元素及原类集
      clearContentCards();
    }
    subtreeHosts = new Set();
    hookCandidates = [];  // v1.3.0（R17-E1）：本次扫描的 [元素, 显示类名] 候选
    bgEffMap = new Map(); // v1.3.0：元素→最近可判不透明底缓存（文档序摊还；v1.2.13 bgClassMap 骨架沿用）
    bgOverrideMap = buildBgOverrideMap(); // v1.3.2（F-1）：轮初构建，必先于 markShells 消费；每轮重建（增量轮亦以 root 查）
    paintLayers = null; paintProbes = 0; // v1.3.10（B）：轮初 reset（增量轮亦）——防 SPA 换节点 stale；null＝惰性分配
    const vw = innerWidth;
    let candidates;
    if (scope) {
      // R11 增量：只处理新增子树（含根自身），不清旧标记——class 添加幂等
      candidates = [scope, ...scope.querySelectorAll("div,section,article,main,aside")];
    } else {
      candidates = [...document.querySelectorAll("div,section,article,main,aside")];
    }
    candidates = candidates.slice(0, 1500);
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.height < 60 || r.width < vw * 0.35 || r.width > vw * 1.6) continue;
      const cs = getComputedStyle(el);
      if (cs.position === "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
      if (!el.querySelector("p,li,h1,h2,h3,h4,blockquote,pre,td,dd")) continue;
      const text = el.innerText;
      if (!text || text.length < 80) continue;
      if (isLightSurface(cs)) {
        addMark(el, "mb-rcard");
        addSubtreeHost(el);
      }
    }
    markShells(scope, mode);
    applySiteRules(scope || root, mode); // v1.3.0（R19-MIN）：全量轮以 root 为查询根；增量轮限批内子树
    markLightInSubtrees();
    if (prevMarks) {
      restoreMarks(prevMarks, mode); // FIX-3 标记回贴＋v1.3.0 显示类族按当前 mode/有效底重派生（FIX-5/6）
    }
    markInverseHooks(mode); // v1.3.0（R17-E1）：全部标记/恢复完成后统一落地候选（互斥保证不变）
  }

  // v1.2.6（P1-1.3）：markChips 与 markDividers 合并为单遍 markShells——两者遍历同一
  // `body *` 列表，原实现两遍 getComputedStyle；单遍内 chip 优先（命中即 continue，
  // 保持原"divider 跳过 rchip"语义），未命中再走分隔条/边框分支。各分支门槛、排除集
  // 与 v1.2.5 逐条一致（divider 分支额外排除 A，chip 分支不排除——均照搬）。
  const SCAN_CAP = 9000;
  function markShells(scope, mode) {
    const minArea = innerWidth * innerHeight * 0.005;
    const els = scope
      ? [scope, ...scope.querySelectorAll("*")].slice(0, SCAN_CAP) // R11 增量：仅新增子树
      : [...document.querySelectorAll("body *")].slice(0, SCAN_CAP);
    for (const el of els) {
      if (el.classList.contains("mb-rcard")) {
        addSubtreeHost(el);
        continue;
      }
      if (/^(INPUT|BUTTON|SELECT|TEXTAREA|CANVAS|SVG|IMG|VIDEO|IFRAME)$/.test(el.tagName)) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      // v1.3.0（R17-E1／SPEC-005 §1＋§4，FIX-4/F5①/F5③）：统一前景保护候选门，dark＋warm 双侧。
      // 惰性：无每元素底分类（v1.2.13 的 bgClassMap.set 无条件路径删除）；cheap pre-gate＝复用
      // :184 本遍 cs（gCS 不增，F5①），仅门控疑似面才走上溯；候选门删 innerText/media 普查
      // （F5③，〔T〕E1 组零读取断言）；真正判据＝inverseClassFor 内 F1 cr<3 门控（达标零反算）。
      if ((mode === "dark" || mode === "warm") && !hasMbClass(el) && Number(cs.opacity) >= 0.3) {
        const cls = inverseClassFor(el, cs, mode, r); // v1.3.10（B）：本遍 gBCR 直传（零重复布局读）
        if (cls) {
          hookCandidates.push([el, cls, !!classifyBg(cs)]); // 第三位＝自身层不透明可判标志（零额外 gCS）
        }
      }
      // 分支一：UI 壳（原 markChips 语义）
      if (r.width >= 40 && r.height >= 16 && r.width * r.height >= minArea &&
          Number(cs.opacity) >= 0.3 && isLightSurface(cs) &&
          !(mediaCovered(el, r.width * r.height) && !(el.innerText || "").trim())) {
        addMark(el, "mb-rchip");
        addSubtreeHost(el);
        continue;
      }
      // 分支二：分隔细条 / 浅色边框（原 markDividers 语义：额外排除 A 与 fixed，宽≥15%vw）
      if (el.tagName === "A" || cs.position === "fixed" || r.width < innerWidth * 0.15) continue;
      if (r.height >= 1 && r.height <= 8 && isLightOpaque(cs)) {
        addMark(el, "mb-rdiv");
        continue;
      }
      if (lightBorderSide(cs)) {
        addMark(el, "mb-rborder");
        addSubtreeHost(el);
      }
    }
  }

  // v1.2.10（P1-1.7 RC-A）：背景覆盖此前只到标记容器自身——容器内后代自绘浅底不被覆盖，
  // 深/暖模式下浅字压浅底（people div.jsnews 1.14、baidu div.wise-dislike 1.23）。对本次
  // 标记遍命中的 .mb-rcard/.mb-rchip/.mb-rborder 子树做后代扫描：浅色面（isLightSurface
  // 同款判据）且宽≥40×高≥16 的后代补标 .mb-rchip 复用既有背景覆盖。面积/视口宽阈值因
  // 上下文已被标记子树限定而豁免；表单/媒体/低透明度/纯图版排除集沿用 chip；已有 mb-* 类者
  // 跳过（四类互斥不变、无第五类）。只扫本次遍历的宿主（不扩全页扫描面、零新监听器）；
  // 后代总预算与 markShells 同源 SCAN_CAP，Set 去重防嵌套重复处理。
  let subtreeHosts = null;
  let hookCandidates = null; // v1.3.0（R17-E1）：本次扫描收集的 [元素, 类名] 候选
  let bgEffMap = null;       // v1.3.0：元素→最近可判不透明底缓存（effectiveBgOf 文档序摊还）
  let bgOverrideMap = null;  // v1.3.2（SPEC-007）：元素→审靶 opaque 底缓存；null＝非命中站（walk 先短路零成本）
  let paintLayers = null;    // v1.3.10（B）：绘制层区域缓存 [{x0,y0,x1,y1,bg|null,node|null}]；bg null＝未知/负缓存区（保祖先底）
  let paintProbes = 0;       // v1.3.10（B）：本轮 elementsFromPoint 计数（上限 PAINT_PROBE_CAP；stats.paintProbes 为累计读数）
  // v1.3.2（SPEC-007 §2／Pro F-1 时序钉死）：bgOverrideMap 每轮 markContentCards 轮初（bgEffMap
  // reset 同点）以 root 为查询根独立轻量 pass 构建——必先于 markShells hook 候选收集（effectiveBgOf
  // walk 唯一最先消费点）；每轮重建防 SPA 换节点 stale（增量轮亦以 root 查，header/section 常驻采集）。
  // 收集判据＝parseRgb(backgroundColor)[3]≥1（透明底不入→仍遮断）。禁并入 applySiteRules（消费点后
  // →同轮 map 恒空永遮断静默失效）；禁模块级一次构建（2.5s 回扫第二轮才生效）。
  function buildBgOverrideMap() {
    const rules = siteRules();
    const sels = rules && rules.bgOverrideSelectors;
    if (!sels || !sels.length) {
      return null;
    }
    const map = new Map();
    for (const sel of sels) {
      let els;
      try {
        els = root.querySelectorAll(sel); // 审靶表同源 root 查询（bare selectors，与 applySiteRules 同通路）
      } catch {
        continue; // 选择器异常（旧内核解析失败等）＝该条惰化，遮断语义不变（docs02 §7 同口径）
      }
      for (const el of els) {
        try {
          const p = parseRgb(getComputedStyle(el).backgroundColor);
          if (p && p[3] >= 1) {
            map.set(el, [p[0], p[1], p[2]]);
          }
        } catch { /* 单元素 gCS 异常＝不收（保守） */ }
      }
    }
    return map.size ? map : null;
  }
  function addSubtreeHost(el) {
    if (subtreeHosts) {
      subtreeHosts.add(el);
    }
  }
  function hasMbClass(el) {
    const c = el.classList;
    return c.contains("mb-rcard") || c.contains("mb-rchip") || c.contains("mb-rdiv") || c.contains("mb-rborder");
  }
  // v1.3.0（R17-E1）：加标记类前清整个显示类族，保证 B2 口径"族不与 mb-* 叠"（跨扫描残留防御；
  // v1.2.13 只清单类 mb-rinverse，同语义扩展）
  function removeFamily(el) {
    const c = el.classList;
    for (const d of DISPLAY_CLASSES) {
      if (c.contains(d)) {
        c.remove(d);
      }
    }
  }
  function addMark(el, cls) {
    removeFamily(el);
    el.classList.add(cls);
  }
  // 上溯判断是否已处于标记（翻底）宿主内——纯 classList 零 gCS（候选落地用；R17② 语义沿用）
  function underMarkedAncestor(el) {
    let p = el.parentElement;
    while (p && p !== root) {
      if (p.classList && (p.classList.contains("mb-rcard") || p.classList.contains("mb-rchip") || p.classList.contains("mb-rdiv"))) {
        return true;
      }
      p = p.parentElement;
    }
    return false;
  }
  // v1.3.0：v1.2.13 旧 classifyBg（light/dark/transparent 三态串）已删——重构版见上方引擎块
  // （返回可判不透明底 [r,g,b]∨null；luminanceTier 明度口径；同名双定义属提升遮蔽事故，
  // 由本注记钉死唯一来源，〔T〕③基线组回归兜底）。
  function markInverseHooks(mode) {
    const list = hookCandidates;
    hookCandidates = null;
    if ((mode !== "dark" && mode !== "warm") || !list || !list.length) {
      return;
    }
    for (const [el, cls, ownOpaque] of list) {
      if (hasMbClass(el) || hasFamClass(el) || !el.isConnected || (!ownOpaque && underMarkedAncestor(el))) {
        continue; // B2：已有 mb-*/已有族类/脱 DOM＝跳过；幂等不重复加
        // v1.3.0（Max F2 同轮洞）：自身层不可判且候选收集后被 markLightInSubtrees 新标记的祖先
        // 翻底＝不落地（标记子树由 R4/R5＋R6 inherit 接管，链上族类会墨压深底 cr1.09——纯
        // classList 上溯零 gCS）；自身有不透明可判底的元素不受祖先翻底影响，照常落地（FIX-1 内
        // 浅底面族不回归）。
      }
      el.classList.add(cls); // 族内互斥：inverseClassFor 每元素只产一类；已入 restore 者 hasFamClass 挡重
    }
  }
  // v1.3.0（N2／F4①）：轮尾挥——无新触发器：R11=B 增量窄化仅限新候选收集面，既有显示类族
  // 承载面每轮（含增量轮）在轮尾按当前有效底重派生（改类/补撤），T1 类主题翻转 stale 窗收窄到
  // 轮次级，不依赖下一轮全量。全量路径＝clear＋重收集＋restore 重派生已覆盖，增量路径补此一遍。
  // 成本：qSA（既有同源名单）＋每族元素一次 gCS；族规模已由 F1 cr<3 门控收敛（非 84% 全量面）。
  function tailSweepHooks(mode) {
    if (mode !== "dark" && mode !== "warm") {
      return;
    }
    let els;
    try {
      els = root.querySelectorAll(FAMILY_SELECTOR);
    } catch {
      return;
    }
    for (const el of els) {
      if (!el.isConnected || hasMbClass(el)) {
        continue; // 已标四类者＝成对改色通路接管，族类由 addMark 已清
      }
      let cs;
      try {
        cs = getComputedStyle(el);
      } catch {
        continue;
      }
      let bg = effectiveBgOf(el, cs, mode);
      if (!bg) {
        continue; // 底不可判（图底等）＝保持现类（族色是调色板值，撤类＝放开站点原前景更坏；不可证伪登记）
      }
      bg = paintVerifyBg(el, cs, bg, mode); // v1.3.10（B）：尾挥按绘制底复查——防"保护错了还判有效"（墨压绘制深渐变而祖先判浅＝假达标保持）
      const cur = DISPLAY_CLASSES.find((d) => el.classList.contains(d)) || null;
      const curFg = familyFg(el, cur);
      if (cur && curFg && crLum(lumOf(curFg), lumOf(bg)) >= 3) {
        continue; // 当前类色 vs 当前有效底已达标＝保护有效，保持（带类元素的可计算前景＝族色，非站点原前景）
      }
      // 类失效（如 T1 底翻转墨压深底 1.19）＝重派生（N2 尾挥本体）。v1.3.1（F-1 形状 B）：
      // removeFamily 已由 bestClassForBg 内部完成（临时撤→复读站点前景判）；返 null＝站点前景
      // 达标＝撤类还原不重加（与 restoreMarks/inverseClassFor 对称）；返类＝加回（add 幂等，
      // cls 与 cur 同值时也只需 add 一次——cls!==cur 条件删除）。
      const cls = bestClassForBg(el, bg);
      if (cls) {
        el.classList.add(cls);
      }
    }
  }
  // ---------- v1.3.0（R19-MIN／SPEC-005 §3）站点静态内嵌规则表（JSON-only，零 storage/UI） ----------
  // 契约条款＝docs04 B2，表实体与不可证伪集登记＝docs05 架构三件 R19 节。schema 对齐 R19 契约
  // {domain, excludeSelectors[], includeSelectors[]}；本子集仅占第一级（站点规则），excludeSelectors
  // 留空、四级处理顺序条款对本表不适用（显式声明）。v1.3.3 增 formSelectors[]／surfaceSelectors[]；
  // v1.3.2 增 bgOverrideSelectors[]。jzzglod 表枚举自 hook84 E2 审计件
  // （.automation\logs\v1.2.14\audit\dark-coverage-uncovered.txt，68 条站点 dark 主题无深底同配
  // ＝真实渲染白面；同源机械提取件 .automation\logs\v1.3.0\jzz-selectors.json）。E3 行内浅底
  // （#C6EFCE/#FFC7CE JS 注入）无选择器可匹配＝不可证伪集（docs05 登记），不入本表。
  const SITE_RULES = [
    // v1.3.3（round20 百度搜索页）：formSelectors＝显式登记的表单控件面（B4 唯一开口，逐选择器人工审靶）。
    // 证据＝.automation\logs\v1.3.3\probe\（www/m 两 host 移动版均 18×button.sc-sublink 恒
    // rgb(245,246,250)，深/暖两侧皆为亮块；BUTTON 不在 includeSelectors 可涂面内）。选择器为实测最小集。
    // v1.3.3b（设备补测）：surfaceSelectors＝白色由 ::before 伪元素绘制的审靶面（伪元素白层
    // 不随 background-color 变化）。设备证据 residual-deep.json：#page/.se-page-bd 的 ::before
    // ＝20px 全宽白条（截图 1 红线处）；zhihu button.ContentItem-more 的 ::before＝177px 白底＋
    // mask 渐变（截图 2 "阅读全文"白渐变）＋按钮本体白底。处理＝标 mb-rsurf，CSS 同时压元素底与伪元素层。
    { domain: "www.baidu.com", excludeSelectors: [], includeSelectors: ["div.wise-dislike"],
      formSelectors: ["button.sc-sublink"],
      surfaceSelectors: ["#page.search-page", ".se-page-bd"] },
    { domain: "m.baidu.com", excludeSelectors: [], includeSelectors: [],
      formSelectors: ["button.sc-sublink"],
      surfaceSelectors: ["#page.search-page", ".se-page-bd"] },
    { domain: "zhihu.com", excludeSelectors: [], includeSelectors: [],
      surfaceSelectors: ["button.ContentItem-more"] },
    // v1.3.11（round26＝backlog P0-11，轮25 真机 CONFIRMED）：mimo studio 弹窗/顶栏 BUTTON 面。
    // 证据 .automation\logs\v1.3.10\probe\mimo-{dark,warm}-audit.json——「你的专属音色」弹窗
    // 我知道了/立即体验（div.shadow-3xl 动作行）、顶栏立即登录（nav）、立即创建（bg-mimo-btn-primary-
    // bg-default）双模各 3 处低对比（dark cr1.22/1.2；warm cr1.55）＝BUTTON 被 B4 双路跳过、
    // 站点前景撞主题底（RC-LINK-CROSS/RC-FORM-WHITE 族）。登记范围＝审靶容器限定，不站级泛涂
    // button.inline-flex（防波及未审品牌 CTA）。「升级」徽章 cr2.58＝残差登记不入本表。
    { domain: "aistudio.xiaomimimo.com", excludeSelectors: [], includeSelectors: [],
      formSelectors: ["div.shadow-3xl button.inline-flex.justify-center",
        "nav button.inline-flex.justify-center",
        "button.bg-mimo-btn-primary-bg-default"] },
    // v1.3.12（round27＝backlog P0-12，轮26 真机 CONFIRMED）：东财系 PC 式顶条 `div.tw-nav`
    // 站点自绘 opaque 白底(247)且无文本子节点面积路不进涂底 → ll 全局链接色压白＝cr1.68×2
    //（网站首页/加收藏，probe/emkx-dark.json）。includeSelectors 审靶＝强制 rchip；host 后缀
    // endsWith 覆盖 kuaixun/要闻/行情各子域，非快页无此节点＝零影响。
    { domain: "eastmoney.com", excludeSelectors: [],
      includeSelectors: ["div.tw-nav"] },
    { domain: "jzzglod.site", excludeSelectors: [], includeSelectors: [
      ".auth-wrap", ".auth-btn.ghost", ".wx-icon-btn", ".wx-icon-btn:hover",
      ".code-field .code-btn:disabled", ".auth-verify-box", ".auth-avatar-prev",
      ".guest-chip", ".user-chip", ".user-chip img", ".user-menu", ".profile-card",
      ".profile-avatar-row img", ".wx-qr-img", ".wx-bind", ".fb-notice-panel",
      ".fb-np-item:hover", ".fb-np-item.unread", ".fb-detail-card", ".fb-d-card",
      ".fb-d-status.done", ".fb-d-status.pending", ".fb-d-reply", ".forum-modal-card",
      ".forum-choice", ".forum-choice:hover", ".forum-choice.active", ".forum-picked",
      ".forum-picked.no", ".delete-confirm", ".g-note", ".g-warn", ".g-cta a",
      ".g-cta a:hover", ".new-site-banner", ".cls-content mark", ".ipo-stat.partial",
      ".fund-top .ft-bar", ".ir-guest-tip", ".tp-track", ".tb-bar",
      ".score-toolbar button.ghost", ".domain-tip-links a", ".domain-tip-links a:hover",
      ".domain-tip-actions .btn-ghost", ".domain-tip-actions .btn-ghost:hover",
      ".sphere-spin-toggle input:checked + .sst-track .sst-thumb",
      ".ss-sync-toggle input:checked + .sst-track .sst-thumb", ".fb-panel", ".fb-tip",
      ".fb-tip.fb-ok", ".fb-tip.fb-err", ".fb-guide .g-later:hover",
      ".mgs-lock-blur .badge", ".mgs-guest-note", "#s10 .ipo-stat.partial",
      ".ev-rg-us", ".ev-rg-cn", ".ev-rg-eu", ".ev-rg-jp", ".ev-rg-uk",
      ".ev-rg-de,.ev-rg-fr", ".ev-rg-au,.ev-rg-ca,.ev-rg-kr,.ev-rg-hk",
      ".ev-rg-other", ".ev-badge", ".ev-cal-empty", ".fw-half.soon",
      "#s15 .mkt-card .ipo-stat.partial"
    ] },
    // v1.3.2（SPEC-007 §2／docs05-3.20 C2 sina）：bgOverrideSelectors＝人工审靶的 opaque 红底＋url
    // 装饰图面（表实体与审靶条款＝docs05 R19 节；header 面设备实证 c2-sina-chain，section 面前置审靶
    // 闸＝EXEC-007〔D〕，不合格回落遮断）。endsWith 律覆盖 news.sina.cn；其它子域无此二类面＝map 空零影响。
    { domain: "sina.cn", excludeSelectors: [], includeSelectors: [], bgOverrideSelectors: ["header.hd_s1", "section#j_comment_nav1"] }
  ];
  function siteRules() {
    let host = "";
    try {
      host = (typeof location !== "undefined" && location && location.hostname) || "";
    } catch {
      host = "";
    }
    for (const r of SITE_RULES) {
      if (host === r.domain || (host.length > r.domain.length && host.endsWith("." + r.domain))) {
        return r;
      }
    }
    return null;
  }
  // include 命中→强制 rchip 涂底（既有通路，不叠第五类、不降 B4 本体判据）。豁免仅 opacity 门；
  // display:none/visibility:hidden 不豁免；B4"表单/媒体标签永不标"默认不豁免（:hover/瞬时态
  // 选择器命中不了属预期惰面，登记 docs05）。零新 storage 键、零新监听。
  // v1.3.3（round20）：formSelectors＝显式登记的表单控件面，是 B4 的唯一开口——仅该表命中的
  // BUTTON/INPUT 等可涂 rchip；includeSelectors 路径的 B4 跳过语义与 v1.3.2 逐字不变（jzzglod
  // ghost button 断言即回归守护）。表为空/未配＝零成本（零额外 qSA）。
  function applySiteRules(scope, mode) {
    if (mode !== "dark" && mode !== "warm") {
      return;
    }
    const rules = siteRules();
    if (!rules) {
      return;
    }
    const passes = [
      { sels: rules.includeSelectors || [], allowForm: false, cls: "mb-rchip" },
      { sels: rules.formSelectors || [], allowForm: true, cls: "mb-rchip" },
      { sels: rules.surfaceSelectors || [], allowForm: true, cls: "mb-rsurf" }
    ];
    for (const pass of passes) for (const sel of pass.sels) {
      let els;
      try {
        els = [...scope.querySelectorAll(sel)];
        if (scope !== root && typeof scope.matches === "function" && scope.matches(sel)) {
          els.unshift(scope); // 增量批根自匹配（r11 批内 root 不在自身 qSA 结果内；matches 缺失＝跳过该路径）
        }
      } catch {
        continue; // 选择器异常/旧内核缺 matches＝该条惰化，不影响其余（docs02 §7 待真机注）
      }
      for (const el of els) {
        if (!pass.allowForm && /^(INPUT|BUTTON|SELECT|TEXTAREA|CANVAS|SVG|IMG|VIDEO|IFRAME)$/.test(el.tagName)) {
          continue; // B4 永不标红线（formSelectors 显式登记面除外，按选择器逐条审靶）
        }
        try {
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden") {
            continue; // display:none 不豁免
          }
        } catch {
          continue;
        }
        addMark(el, pass.cls); // 豁免 opacity≥0.3 与全部尺寸/文本门槛（静态表＝人工审靶面）；surfaceSelectors 标 mb-rsurf（伪元素白层）
      }
    }
  }
  function markLightInSubtrees() {
    const hosts = subtreeHosts;
    subtreeHosts = null;
    if (!hosts || !hosts.size) {
      return;
    }
    const seen = new Set();
    let budget = SCAN_CAP;
    for (const host of hosts) {
      let kids;
      try { kids = host.querySelectorAll("*"); } catch { continue; }
      for (const el of kids) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (--budget < 0) return;
        if (hasMbClass(el)) continue;
        if (/^(INPUT|BUTTON|SELECT|TEXTAREA|CANVAS|SVG|IMG|VIDEO|IFRAME)$/.test(el.tagName)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 16) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        if (Number(cs.opacity) < 0.3) continue;
        if (!isLightSurface(cs)) continue;
        if (mediaCovered(el, r.width * r.height) && !(el.innerText || "").trim()) continue;
        addMark(el, "mb-rchip");
      }
    }
  }

  // v1.2.4：懒加载/SPA 插入的新节点此前永不被扫描（只在 apply 时扫一次）→
  // 滚动加载后深色面残留。childList 观察＋300ms 防抖；类名改动不触发 childList，无自激循环。
  // v1.2.8 R11：重扫改增量——只处理批内新增子树（class 添加幂等，不清旧标记）；
  // 护栏＝新增根>64 或子树总量>6000 或测量异常 → 回退全量重扫（等价 v1.2.7 行为）。
  let rescanTimer = null;
  let pendingAdded = [];
  function scheduleRescan(records) {
    for (const rec of records || []) {
      for (const nd of rec.addedNodes || []) {
        if (nd.nodeType === 1) {
          pendingAdded.push(nd);
        }
      }
    }
    if (rescanTimer) {
      return;
    }
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      const mode = root.getAttribute("data-mb-reading-mode");
      const batch = pendingAdded.splice(0, pendingAdded.length);
      if (mode !== "warm" && mode !== "dark") {
        return;
      }
      let size = batch.length;
      let big = size > 64;
      for (let i = 0; i < batch.length && !big; i++) {
        try { size += batch[i].querySelectorAll("*").length; if (size > 6000) big = true; } catch { big = true; }
      }
      try {
        if (big) {
          stats.fallbackFullRescans++;
          scan(mode, true, null); // 全量回退（含 clear）
        } else if (batch.length) {
          const t0 = nowMs();
          for (const el of batch) { markContentCards(mode, el); }
          tailSweepHooks(mode); // v1.3.0（N2/F4①）：增量轮轮尾挥——既有显示类族按当前有效底重派生
          const dt = Math.round(nowMs() - t0);
          stats.rounds++; stats.rescanRounds++; stats.incrementalRounds++;
          stats.lastMs = dt; if (dt > stats.maxMs) stats.maxMs = dt;
          for (const el of batch) { scheduleDeferred(el); } // v1.3.14（轮29）：新挂载子树迟到复扫入列（抽屉/portal 主案）
        }
      } catch { /* 增量出错：本轮放弃，下一批防抖仍会兜底 */ }
    }, 300);
  }

  // v1.3.14（轮29＝P1-2 兜底主案）：迟到复扫——新挂载子树（portal/抽屉/懒载）首次扫描时站点样式
  // 常未生效（变量未解析＝底判深/透明），CSS 生效**不产生任何 DOM 变更**＝属性观察也听不到，
  // 唯一可靠唤醒＝挂载事件入列＋1.5s（样式/动画落定窗）后经既有 markContentCards(mode, scope)
  // 单源重走一遍（幂等：add/restore 语义原生复用）。预算＝入列≤24 且同元素去重；每次执行≤12 个
  // 作用域（超出记 deferredDrops 丢弃＝保持现有保护）；off/无模式＝清空零动作；大子树（>6000）跳过。
  let deferredScopes = [], deferredTimer = null;
  function scheduleDeferred(el) {
    if (!el || el.nodeType !== 1) { return; }
    if (deferredScopes.indexOf(el) !== -1 || deferredScopes.length >= 24) { return; }
    deferredScopes.push(el);
    if (deferredTimer) { return; }
    deferredTimer = setTimeout(() => {
      deferredTimer = null;
      const mode = root.getAttribute("data-mb-reading-mode");
      if (mode !== "dark" && mode !== "warm") { deferredScopes = []; return; }
      const batch = deferredScopes.splice(0, 12);
      if (deferredScopes.length) { stats.deferredDrops += deferredScopes.length; deferredScopes = []; }
      let done = 0;
      for (const sc of batch) {
        if (!sc.isConnected) { continue; }
        try {
          let n = 0; const it = sc.querySelectorAll("*");
          for (const q of it) { n++; if (n > 6000) { stats.deferredDrops++; n = -1; break; } } // 超大子树＝跳过不降级
          if (n < 0) { continue; }
          markContentCards(mode, sc); done++;
        } catch { /* 单 scope 出错＝弃该 scope */ }
      }
      if (done) { try { tailSweepHooks(mode); } catch { /* 尾挥失败＝本轮迟到窗作废 */ } stats.deferredRechecks++; }
    }, 1500);
  }
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(scheduleRescan).observe(root, { childList: true, subtree: true });
  }

  // v1.3.14（轮29＝P1-2 兜底／2.8 族架构债清偿）：迁移窗复核观察器。R11=B 窄化规格的本体语义
  // ＝"增量扫描不监听属性"，该本体不动；本块新增的只是**复核唤醒器**——已带显示换色族类的元素
  // 其 class/style 属性变化（＝站点样式迟到，实际底可能已变，抽屉白卡态正例）时，400ms 防抖后
  // 走既有 tailSweepHooks 单通路重派生，绝不另起增量扫描。三重成本守护：①回调只认 FAMILY_SELECTOR
  // 命中元素（其余属性抖动＝jzzglod tickers 高频面，直接返回零成本）；②每分钟 ≤8 窗封顶，超限
  // 只记 recheckDrops 不复核（已有保护保持现状，不降级）；③复核期自激抑制＝悬挂标志＋结束
  // takeRecords 清空自身触发的记录（B5 红线从 childList 延伸到属性面）。off/无模式＝零动作。
  if (typeof MutationObserver !== "undefined") {
    let recheckTimer = null, recheckSuspended = 0, recheckBudget = 8, recheckWindow = Date.now();
    const recheckMo = new MutationObserver((muts) => {
      if (recheckSuspended > 0) { return; }
      let hit = false;
      for (const m of muts) {
        const t = m.target;
        try { if (t.nodeType === 1 && t.matches && t.matches(FAMILY_SELECTOR)) { hit = true; break; } } catch { /* 脱离/退化元素＝不命中 */ }
      }
      if (!hit) { return; }
      const now = Date.now();
      if (now - recheckWindow > 60000) { recheckWindow = now; recheckBudget = 8; }
      if (recheckBudget <= 0) { stats.recheckDrops++; return; }
      recheckBudget--;
      if (recheckTimer) { clearTimeout(recheckTimer); }
      recheckTimer = setTimeout(() => {
        recheckTimer = null;
        const mode = root.getAttribute("data-mb-reading-mode");
        if (mode !== "dark" && mode !== "warm") { return; }
        recheckSuspended++;
        try { tailSweepHooks(mode); stats.rechecks++; } catch { /* 复核出错＝放弃本窗，保护保持现类 */ }
        finally { try { recheckMo.takeRecords(); } catch { /* takeRecords 缺失＝悬挂标志已足够（单线程下一拍复位） */ } recheckSuspended--; }
      }, 400);
    });
    recheckMo.observe(root, { attributes: true, attributeFilter: ["class", "style"], subtree: true });
  }

  // v1.2.10（P1-1.7 RC-B2）：初扫时机缺口——document_idle 时站点内容可能未就绪，满足全部
  // 判据的浅色块（people #rm_topnav）被漏标，强制全量重扫即可标上。一次性延迟全量回扫：
  // window load（once）与初扫后 2.5s 定时器双触发取先到者，lateRescanDone flag 防重；执行
  // 时仅 warm/dark 走既有全量 scan（含 clear 语义），off 零动作。不做周期回扫、不加
  // attributes/characterData 监听（R11=B 窄化规格边界）。
  // v1.2.11（FIX-2 竞态修复，Spec v1.1）：arm 移到 storage 回读完成后的首次 apply——已加载页
  //（readyState=complete、load 立即触发）不会在 mode 未定时消费 flag；done 只在 warm/dark
  // 实际执行回扫后置位，off/未定触发只释放 armed 供下次 warm/dark apply 重挂。readyState
  // 第三触发属未获批的范围漂移，按 PM 裁决删除，只留 load(once)＋2.5s 双触发。
  let lateRescanDone = false;
  let lateRescanArmed = false;
  function lateRescan() {
    if (lateRescanDone) {
      return;
    }
    const mode = root.getAttribute("data-mb-reading-mode");
    if (mode !== "warm" && mode !== "dark") {
      lateRescanArmed = false; // 未执行回扫：允许后续 warm/dark apply 重新挂载
      return;
    }
    scan(mode, true); // 全量路径（scope undefined → clear＋重建）
    lateRescanDone = true; // 实际执行后消费唯一一次回扫
  }
  function armLateRescan(mode) {
    if (lateRescanDone || lateRescanArmed) {
      return;
    }
    if (mode !== "warm" && mode !== "dark") {
      return; // off 态零动作：不挂任何延迟触发
    }
    lateRescanArmed = true;
    setTimeout(lateRescan, 2500);
    addEventListener("load", lateRescan, { once: true });
  }

  // v1.2.2：真机实测（jzzglod.site）卡片判据外的白底残留全是 UI 壳——标签条高 49/38、
  // 胶囊 112×32、二维码条无块级文字，均够不到卡片判据。凡“自带浅色不透明底”的可见块
  // 都标 .mb-rchip；排除表单控件/媒体元素/半透明/过小碎片，以及“图片占面积≥45% 且无文字”
  // 的纯图版（logo 牌等）；图+文混排条（如二维码+公众号名）仍改色——图片自带像素不受影响。
  function mediaCovered(el, area) {
    let acc = 0;
    for (const m of el.querySelectorAll("img,canvas,svg,video")) {
      const r = m.getBoundingClientRect();
      acc += r.width * r.height;
      if (acc / area >= 0.45) {
        return true;
      }
    }
    return false;
  }

  function refresh() {
    return chrome.storage.local.get({
      readingMode: "off",
      readingSchedule: DEFAULT_SCHEDULE
    }).then(
      ({ readingMode, readingSchedule }) => {
        const mode = effectiveMode(readingMode, readingSchedule || DEFAULT_SCHEDULE);
        apply(mode);
        armLateRescan(mode); // v1.2.11：storage 回读完成、mode 已定后才 arm
      },
      () => console.warn("阅读助手：暂时无法读取已保存设置")
    );
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "APPLY_READING_MODE") {
      return;
    }
    refresh().then(() => sendResponse({ ok: true }));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") {
      return;
    }
    if (changes.readingMode || changes.readingSchedule || changes.boundaryTick) {
      refresh();
    }
  });

  refresh();
})();

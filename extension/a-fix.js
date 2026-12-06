/*
 * A 方案修复域（2026-12-06，v1.3.8）
 * 仅承载“百度搜索按钮”运行时适配，基座 content.js 保持通用扫描/前景引擎：
 *   - 站点：www.baidu.com / m.baidu.com
 *   - 目标：button.se-bn（实测含 #se-bn 与 #se-bn2 两 id）
 *   - 行为：dark/warm 时加 mb-rchip（复用基座标记 CSS）；off/未定则移除
 *   - 触发：html[data-mb-reading-mode] 属性变化 + body childList（SPA 晚插），300ms 防抖
 * 不新增权限/storage 键；不触碰基座扫描预算。
 */
(() => {
  "use strict";

  if (globalThis.__mbAFixReady) {
    return;
  }
  globalThis.__mbAFixReady = true;

  let host = "";
  try {
    host = (typeof location !== "undefined" && location && location.hostname) || "";
  } catch {
    host = "";
  }
  if (host !== "www.baidu.com" && host !== "m.baidu.com") {
    return;
  }

  const SELECTOR = "button.se-bn";
  const MARK = "mb-rchip";

  function sync() {
    let mode = null;
    try {
      mode = document.documentElement.getAttribute("data-mb-reading-mode");
    } catch {
      return;
    }
    const on = mode === "dark" || mode === "warm";
    let els;
    try {
      els = document.querySelectorAll(SELECTOR);
    } catch {
      return;
    }
    for (const el of els) {
      if (on) {
        el.classList.add(MARK);
      } else {
        el.classList.remove(MARK);
      }
    }
  }

  let timer = null;
  function schedule() {
    if (timer) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      sync();
    }, 300);
  }

  if (typeof MutationObserver !== "undefined") {
    try {
      new MutationObserver(schedule).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-mb-reading-mode"]
      });
    } catch { /* 属性观察失败不影响首轮 sync */ }
    try {
      new MutationObserver(schedule).observe(document.body, {
        childList: true,
        subtree: true
      });
    } catch { /* body 未就绪时跳过；首轮 sync 仍执行 */ }
  }

  sync();
})();
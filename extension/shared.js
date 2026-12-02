"use strict";

// 冷暖阅读助手 · 调度/判定共享件（P1-1.2：消灭 toMinutes/effectiveMode 三份拷贝）
// 分发：background.js 经 importScripts；content 经 manifest content_scripts 首位；
// panel.html 经 <script src> 先于 panel.js。三个上下文共用同一份语义，杜绝
// "panel 版与 background/content 版对 warm==dark／非法模式处理分歧"复发。
// 注意：本文件用 var/function 顶层声明（非 const），保证 Service Worker
// importScripts 与 vm 测试沙箱中均可作全局属性访问。

var MODES = ["off", "warm", "dark", "auto"];
var DEFAULT_SCHEDULE = { warmFrom: "06:30", darkFrom: "18:30" };

function toMinutes(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function validSchedule(s) {
  return !!s && toMinutes(s.warmFrom) !== null && toMinutes(s.darkFrom) !== null;
}

// 生效模式统一语义（v1.2.6 定标）：
//  非 auto：合法值原样返回，非法值一律 "off"（取 content 版严格语义，panel 版宽松路径废除）；
//  auto：[暖色起点, 深色起点) 为暖色、其余深色，支持跨午夜；
//  warm==dark 或时间非法：恒 "warm"（与 background 闹钟调度一致——闹钟到点后仍判 warm）。
function effectiveMode(mode, schedule) {
  if (mode !== "auto") {
    return MODES.includes(mode) && mode !== "auto" ? mode : "off";
  }
  const warmMin = toMinutes(schedule?.warmFrom);
  const darkMin = toMinutes(schedule?.darkFrom);
  if (warmMin === null || darkMin === null || warmMin === darkMin) {
    return "warm";
  }
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const inRange = warmMin <= darkMin
    ? cur >= warmMin && cur < darkMin
    : cur >= warmMin || cur < darkMin;
  return inRange ? "warm" : "dark";
}

function nowMinutes(now) {
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
}

// 距下一个边界（暖色起点或深色起点）还有多少分钟
function minutesToNext(warmMin, darkMin, now) {
  const cur = nowMinutes(now);
  const delta = (target) => {
    let d = target - cur;
    if (d <= 0) d += 1440;
    return d;
  };
  return Math.max(1, Math.ceil(Math.min(delta(warmMin), delta(darkMin))));
}

"use strict";

// P1-1.2：调度/判定函数单一来源（toMinutes/validSchedule/minutesToNext/MODES/DEFAULT_SCHEDULE）
importScripts("shared.js");

// 冷暖阅读助手 Service Worker：设置校验、边界闹钟调度（参考 automaticDark 的
// “到点重排 + 只在变化时写入”模型；未列出的 API/参数一律不用，故仅用 delayInMinutes）。
const ALARM_NAME = "mb-reading-boundary";

// 手机端主入口：点击扩展图标打开底部面板（规范 §3/§4：不依赖后台自动弹出，
// 且与 action.default_popup 互斥——manifest 已移除 default_popup）
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(
  () => console.warn("无法启用图标打开面板")
);

async function loadState() {
  const obj = await chrome.storage.local.get({
    readingMode: "off",
    readingSchedule: DEFAULT_SCHEDULE
  });
  const mode = MODES.includes(obj.readingMode) ? obj.readingMode : "off";
  const schedule = validSchedule(obj.readingSchedule) ? obj.readingSchedule : DEFAULT_SCHEDULE;
  return { mode, schedule };
}

async function rescheduleBoundary({ mode, schedule }) {
  if (mode !== "auto") {
    await chrome.alarms.clear(ALARM_NAME).catch(() => {});
    return;
  }
  const warmMin = toMinutes(schedule.warmFrom);
  const darkMin = toMinutes(schedule.darkFrom);
  await chrome.alarms.create(ALARM_NAME, {
    delayInMinutes: minutesToNext(warmMin, darkMin, new Date())
  });
}

async function bumpTick() {
  // 只写一次存储，靠 storage.onChanged 唤醒所有已打开页面；
  // 任务状态全部落在 storage，不依赖 Service Worker 内存驻留。
  await chrome.storage.local.set({ boundaryTick: Date.now() });
}

chrome.runtime.onInstalled.addListener(() => { reschedule(); });
chrome.runtime.onStartup.addListener(() => { reschedule(); });

async function reschedule() {
  try {
    const state = await loadState();
    await rescheduleBoundary(state);
    await bumpTick();
  } catch {
    // 初始化失败静默重试交给下次事件；内容脚本自身也会按时钟计算生效模式
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return;
  }
  if (message?.type === "SAVE_READING_SETTINGS") {
    const mode = message.mode;
    const schedule = message.schedule;
    if (!MODES.includes(mode)) {
      sendResponse({ ok: false, error: "无效阅读模式" });
      return;
    }
    if (mode === "auto" && !validSchedule(schedule)) {
      sendResponse({ ok: false, error: "时间格式应为 HH:MM" });
      return;
    }
    const payload = { readingMode: mode };
    if (validSchedule(schedule)) {
      payload.readingSchedule = { warmFrom: schedule.warmFrom, darkFrom: schedule.darkFrom };
    }
    chrome.storage.local.set(payload).then(
      async () => {
        const state = await loadState();
        await rescheduleBoundary(state);
        await bumpTick();
        sendResponse({ ok: true });
      },
      () => sendResponse({ ok: false, error: "保存失败，请重试" })
    );
    return true;
  }
  if (message?.type === "GET_READING_SETTINGS") {
    loadState().then(
      (state) => sendResponse({ ok: true, mode: state.mode, schedule: state.schedule }),
      () => sendResponse({ ok: false, error: "读取设置失败" })
    );
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM_NAME) {
    return;
  }
  (async () => {
    const state = await loadState();
    if (state.mode === "auto") {
      await bumpTick();
      await rescheduleBoundary(state);
    }
  })().catch(() => {});
});

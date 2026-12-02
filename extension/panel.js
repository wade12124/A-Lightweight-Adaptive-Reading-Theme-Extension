// P1-1.2：toMinutes/effectiveMode/validSchedule/DEFAULT_SCHEDULE 由 shared.js 提供
// （panel.html 中 <script src="shared.js"> 先于本文件加载；正则拷贝一并废除，校验走 validSchedule）
const status = document.getElementById("status");
const autoBox = document.getElementById("autoBox");
const warmFrom = document.getElementById("warmFrom");
const darkFrom = document.getElementById("darkFrom");
const buttons = [...document.querySelectorAll("button[data-mode]")];

const MODE_TEXT = { warm: "暖色", dark: "深色", off: "关闭", auto: "自动" };

function selectMode(mode) {
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  autoBox.hidden = mode !== "auto";
}

function currentSchedule() {
  return { warmFrom: warmFrom.value, darkFrom: darkFrom.value };
}

async function saveMode(mode) {
  for (const button of buttons) {
    button.disabled = true;
  }
  try {
    const schedule = currentSchedule();
    if (mode === "auto" && !validSchedule(schedule)) {
      throw new Error("请填写有效时间（HH:MM）");
    }
    const result = await chrome.runtime.sendMessage({
      type: "SAVE_READING_SETTINGS",
      mode,
      schedule
    });
    if (!result?.ok) {
      throw new Error(result?.error || "未能保存设置");
    }
    selectMode(mode);
    await confirmCurrentPage(mode);
  } catch (error) {
    status.textContent = error.message || "操作失败，请重试。";
  } finally {
    for (const button of buttons) {
      button.disabled = false;
    }
  }
}

async function confirmCurrentPage(mode) {
  const label = mode === "off" ? "已关闭阅读主题" : mode === "auto" ? "自动模式已开启" : `已切换为${MODE_TEXT[mode]}主题`;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!Number.isInteger(tab?.id) || tab.id <= 0) {
      status.textContent = `${label}，全局设置已保存，请打开网页查看效果。`;
      return;
    }
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: "APPLY_READING_MODE" });
      status.textContent = response?.ok
        ? `${label}，当前页已应用。`
        : `${label}，全局设置已保存，当前页未应用。`;
    } catch {
      status.textContent = `${label}，全局设置已保存；当前页未注入（可能是浏览器自带页面），请在普通网页查看。`;
    }
  } catch {
    status.textContent = `${label}，全局设置已保存。`;
  }
}

for (const button of buttons) {
  button.addEventListener("click", () => saveMode(button.dataset.mode));
}

for (const input of [warmFrom, darkFrom]) {
  input.addEventListener("change", () => {
    const [active] = buttons.filter((b) => b.getAttribute("aria-pressed") === "true");
    if (active?.dataset.mode === "auto") {
      saveMode("auto");
    }
  });
}

// 面板保持打开时，同步外部变化（到点切换、其它页面保存）
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") {
    return;
  }
  if (changes.readingMode) {
    selectMode(changes.readingMode.newValue);
  }
  if (changes.readingSchedule && changes.readingSchedule.newValue) {
    const s = changes.readingSchedule.newValue;
    if (s.warmFrom) warmFrom.value = s.warmFrom;
    if (s.darkFrom) darkFrom.value = s.darkFrom;
  }
  if (changes.readingMode || changes.readingSchedule || changes.boundaryTick) {
    chrome.storage.local.get({ readingMode: "off", readingSchedule: DEFAULT_SCHEDULE }).then(
      ({ readingMode, readingSchedule }) => {
        if (readingMode === "auto") {
          const eff = effectiveMode("auto", readingSchedule || DEFAULT_SCHEDULE);
          status.textContent = `自动模式运行中，当前生效：${MODE_TEXT[eff]}。`;
        }
      }
    );
  }
});

chrome.runtime.sendMessage({ type: "GET_READING_SETTINGS" }).then(
  (result) => {
    if (result?.ok) {
      if (result.schedule?.warmFrom) warmFrom.value = result.schedule.warmFrom;
      if (result.schedule?.darkFrom) darkFrom.value = result.schedule.darkFrom;
      selectMode(result.mode);
      if (result.mode === "auto") {
        const eff = effectiveMode("auto", result.schedule || DEFAULT_SCHEDULE);
        status.textContent = `自动模式运行中，当前生效：${MODE_TEXT[eff]}。`;
        return;
      }
    }
    status.textContent = "请选择阅读主题。";
  },
  () => { status.textContent = "读取设置失败，请重试。"; }
);

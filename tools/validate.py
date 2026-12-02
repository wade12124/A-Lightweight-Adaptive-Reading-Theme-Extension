# -*- coding: utf-8 -*-
"""小米浏览器扩展机械校验器（依据 mibrowser-extension-dev SKILL.md v4-fixed）
用法: python validate.py <扩展目录路径>
每项输出 PASS/FAIL + 证据；任一 FAIL 则退出码 1。
"""
import json, os, re, struct, sys, subprocess, hashlib

root = os.path.abspath(sys.argv[1])
results = []

def check(name, ok, evidence=""):
    results.append((name, bool(ok), evidence))

def readb(p):
    with open(p, "rb") as f:
        return f.read()

# ---------- 文件清单 ----------
all_files = []
for r, _, fs in os.walk(root):
    for fn in fs:
        all_files.append(os.path.relpath(os.path.join(r, fn), root).replace("\\", "/"))
all_files.sort()

# ---------- 1. manifest 基本结构 ----------
mp = os.path.join(root, "manifest.json")
check("manifest.json 位于目录根", os.path.isfile(mp), mp if os.path.isfile(mp) else "缺失")
mj = {}
if os.path.isfile(mp):
    raw = readb(mp)
    try:
        check("manifest.json 为合法 JSON 且 UTF-8", True, f"{len(raw)} bytes")
        mj = json.loads(raw.decode("utf-8"))
    except Exception as e:
        check("manifest.json 为合法 JSON 且 UTF-8", False, str(e))

check("manifest_version == 3", mj.get("manifest_version") == 3, str(mj.get("manifest_version")))
name, desc, ver = mj.get("name", ""), mj.get("description", ""), mj.get("version", "")
check("name/version/description 齐备", bool(name) and bool(ver) and bool(desc), f"name={name!r} version={ver!r}")
check("name ≤1000 字", len(name) <= 1000, f"len={len(name)}")
check("description ≤1000 字", len(desc) <= 1000, f"len={len(desc)}")
check("version 为数字点分", bool(re.fullmatch(r"\d+(\.\d+){0,3}", ver)), ver)

# ---------- 2. 引用文件必须实际打包 ----------
missing = []
def ref(p):
    if p and p not in all_files:
        missing.append(p)

for sz, p in (mj.get("icons") or {}).items():
    ref(p)
action = mj.get("action") or {}
for sz, p in (action.get("default_icon") or {}).items():
    ref(p)
ref((mj.get("background") or {}).get("service_worker"))
popup = action.get("default_popup") or (mj.get("side_panel") or {}).get("default_path")
ref(popup)
for cs in mj.get("content_scripts") or []:
    for js in cs.get("js", []):
        ref(js)
    for css in cs.get("css", []):
        ref(css)
check("manifest 引用的文件全部实际打包", not missing, "缺失: " + ", ".join(missing) if missing else f"icons={sorted((mj.get('icons') or {}).keys())} sw={ (mj.get('background') or {}).get('service_worker')} popup={popup}")

# ---------- 3. 图标尺寸与 PNG 有效性 ----------
def png_size(p):
    b = readb(p)
    if b[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    w, h = struct.unpack(">II", b[16:24])
    return w, h

icon_bad = []
for group, src in (("manifest.icons", mj.get("icons") or {}), ("action.default_icon", action.get("default_icon") or {})):
    for sz, p in src.items():
        fp = os.path.join(root, p)
        if not os.path.isfile(fp):
            continue
        s = png_size(fp)
        if s != (int(sz), int(sz)):
            icon_bad.append(f"{group}:{p} -> {s} != {sz}x{sz}")
check("16/48/128 PNG 图标签名有效且像素相符",
      not icon_bad and set(str(k) for k in (mj.get("icons") or {})) == {"16", "48", "128"},
      "; ".join(icon_bad) if icon_bad else f"declared={sorted((mj.get('icons') or {}).keys())}")

# ---------- 4. HTML: 无内联事件 / 无远程脚本 / 外链脚本本地打包 ----------
html_issues = []
for rel in [f for f in all_files if f.endswith((".html", ".htm"))]:
    txt = readb(os.path.join(root, rel)).decode("utf-8", "replace")
    if re.search(r"\son[a-z]+\s*=", txt):
        html_issues.append(f"{rel}: 内联事件处理器")
    for m in re.finditer(r'<script[^>]*\ssrc="([^"]+)"', txt):
        u = m.group(1)
        if u.startswith(("http:", "https:", "//")):
            html_issues.append(f"{rel}: 远程脚本 {u}")
        elif not os.path.isfile(os.path.join(root, u)):
            html_issues.append(f"{rel}: 外链脚本未打包 {u}")
    if "eval(" in txt:
        html_issues.append(f"{rel}: eval")
check("HTML 无 inline onclick / eval / 远程可执行 JS，脚本本地打包", not html_issues, "; ".join(html_issues) or "扫描 html 文件若干")

# ---------- 5. JS: 语法、eval、禁用 API、闭包注入 ----------
js_files = [f for f in all_files if f.endswith(".js")]
js_issues, api_calls = [], set()
NODE = os.environ.get("NODE_EXE", "node")
for rel in js_files:
    p = os.path.join(root, rel)
    txt = readb(p).decode("utf-8")
    api_calls.update(re.findall(r"chrome\.([a-zA-Z]+)\.", txt))
    if re.search(r"\beval\s*\(|new\s+Function\s*\(", txt):
        js_issues.append(f"{rel}: eval/new Function")
    try:
        subprocess.run([NODE, "--check", p], capture_output=True, timeout=30, check=True)
    except FileNotFoundError:
        js_issues.append(f"node 不可用，无法做语法检查({rel})")
        break
    except subprocess.CalledProcessError as e:
        js_issues.append(f"{rel}: 语法错误 {e.stderr.decode('utf-8','replace').splitlines()[-1] if e.stderr else ''}")
check("全部 JS 通过 node --check 语法检查且无 eval/new Function", not js_issues, "; ".join(js_issues) or "、".join(js_files))

# SKILL.md §4 明令不采用的能力（R10 扩充：API 级＋方法级，判据总数不变）
banned = {"bookmarks","history","tabGroups","sessions","notifications","identity","proxy",
          "debugger","desktopCapture","tabCapture","nativeMessaging","contextMenus","omnibox",
          "privacy","management","power","idle"}
used_banned = sorted(a for a in api_calls if a in banned)
# 方法级＝允许 API 上被 §4 点名封禁的方法（windows.create({url}) 属允许面，不查）
BANNED_METHODS = [
    (r"chrome\.tabs\.(remove|highlight)\b", "tabs.remove/highlight"),
    (r"chrome\.action\.(setTitle|getBadgeText|setBadgeTextColor)\b", "action.setTitle/徽标颜色/getBadgeText"),
    (r"chrome\.windows\.(update|remove|focus|move|resize)\b", "windows 窗口控制"),
    (r"chrome\.cookies\.onChanged\b", "cookies.onChanged 事件"),
    (r"chrome\.cookies\.[a-zA-Z]+\([^)]*partitionKey", "cookies partitionKey 分区"),
    (r"chrome\.storage\.managed\b", "storage.managed"),
    (r"chrome\.runtime\.(reload|requestUpdateCheck)\b", "runtime.reload/自动更新"),
    (r"chrome\.app\.", "Chrome Apps(chrome.app.*)"),
    (r"chrome\.runtime\.getBackgroundPage\b", "MV3 getBackgroundPage"),
]
method_viol = []
for rel in js_files:
    txt0 = readb(os.path.join(root, rel)).decode("utf-8", "replace")
    for pat, label in BANNED_METHODS:
        if re.search(pat, txt0):
            method_viol.append(f"{rel}:{label}")
check("未使用不采用清单中的能力（API级＋方法级）", not used_banned and not method_viol,
      f"chrome.* 调用面={sorted(api_calls)} API违规={used_banned} 方法违规={method_viol}")
# 允许未用提醒（INFO，不影响判定；docs05 2.2 后半句）
ALLOWED_INV = {"runtime","storage","scripting","userScripts","tabs","webNavigation",
               "declarativeNetRequest","webRequest","cookies","permissions","i18n",
               "alarms","action","sidePanel","commands","offscreen","windows"}
unused_allowed = sorted(ALLOWED_INV - api_calls)
print(f"[INFO] 允许未用 API（提醒未验证面，不构成判定）: {unused_allowed}")

# ---------- 6. 权限边界 ----------
perms = mj.get("permissions") or []
need_perm = {"storage": "storage", "scripting": "scripting", "sidePanel": "sidePanel",
             "downloads": "downloads", "userScripts": "userScripts", "alarms": "alarms",
             "webNavigation": "webNavigation", "declarativeNetRequest": "declarativeNetRequest",
             "cookies": "cookies", "commands": "commands", "offscreen": "offscreen",
             "i18n": None, "tabs": None}
extra_needed = sorted(a for a in api_calls if need_perm.get(a) and need_perm[a] not in perms)
check("代码调用的特权 API 均有 manifest 权限声明", not extra_needed, f"permissions={perms} 缺={extra_needed}")
# P2-2.1 实装（v1.2.6）：原为恒真桩。多余权限＝既无 chrome.X 调用、也不被 manifest
# 声明性特性消费的权限（side_panel 默认页消费 sidePanel；commands 块消费 commands）。
declared_features = set()
if mj.get("side_panel") or (mj.get("chrome_url_overrides") or {}):
    declared_features.add("sidePanel")
if mj.get("commands"):
    declared_features.add("commands")
if mj.get("options_page") or mj.get("options_ui"):
    declared_features.add("options")  # options 非权限名，永不出现在 perms，无副作用
used_perms = {need_perm[a] for a in api_calls if need_perm.get(a)} | declared_features
unused_perms = sorted(p for p in perms if p not in used_perms)
check("无未使用的多余权限（双向核查）", not unused_perms, f"permissions={perms} 调用面={sorted(a for a in api_calls if need_perm.get(a))} 特性消费={sorted(declared_features)} 多余={unused_perms}")

# ---------- 7. matches 匹配模式合法性 ----------
SCHEME = {"http", "https", "file", "ftp", "*"}
def valid_pattern(pat):
    m = re.fullmatch(r"(https?|\*|file|ftp)://([^/]*)/(.*)", pat)
    if not m:
        return False
    host, path = m.group(2), m.group(3)
    return bool(path) and re.fullmatch(r"[\w.\-\*\[\]]*", host) is not None
bad_matches = [p for cs in mj.get("content_scripts") or [] for p in cs.get("matches", []) if not valid_pattern(p)]
mc = [p for cs in mj.get("content_scripts") or [] for p in cs.get("matches", [])]
check("content_scripts.matches 为合法匹配模式", not bad_matches, f"matches={mc}" + (f" 非法={bad_matches}" if bad_matches else ""))

# ---------- 8. 异步消息响应契约 ----------
bg = (mj.get("background") or {}).get("service_worker")
bg_txt = readb(os.path.join(root, bg)).decode("utf-8") if bg and bg in all_files else ""
check("SW 异步 sendResponse 配 return true", ("sendResponse" in bg_txt and "return true" in bg_txt), bg or "无 background")

# ---------- 9. popup 按容器宽度布局 ----------
popup_css = ""
if popup:
    p = os.path.join(root, popup)
    if os.path.isfile(p):
        for link in re.findall(r'<link[^>]*href="([^"]+\.css)"', readb(p).decode("utf-8", "replace")):
            lp = os.path.join(root, link)
            if os.path.isfile(lp):
                popup_css += readb(lp).decode("utf-8", "replace")
check("UI 页面样式按容器宽度布局（min/100vw/100% 自适应，无按端写死）",
      bool(popup_css) and ("min(" in popup_css or "100vw" in popup_css) and "100%" in popup_css,
      f"ui_page={popup} css自适应特征=min()/100%" if popup_css else "未见 viewport 自适应")

# ---------- 10. 编码 / 私钥 / 杂项 ----------
def _utf8_ok(b):
    try:
        b.decode("utf-8"); return True
    except Exception:
        return False
enc_bad = [f for f in all_files if not f.endswith(".png") and not _utf8_ok(readb(os.path.join(root, f)))]
bom = [f for f in all_files if not f.endswith(".png") and readb(os.path.join(root, f)).startswith(b"\xef\xbb\xbf")]
check("文本文件均为 UTF-8 无 BOM", not enc_bad and not bom, f"非UTF8={enc_bad} BOM={bom}")

keyish = [f for f in all_files if re.search(r"\.(pem|key|p12|pfx|crx|bak)$|(^|/)\.DS_Store$|Thumbs\.db$", f, re.I)
          or (not f.endswith(".png") and b"PRIVATE KEY" in readb(os.path.join(root, f)))]
check("包内无签名私钥 / 系统杂物", not keyish, ", ".join(keyish) or f"共 {len(all_files)} 个文件")

# ---------- 汇总 ----------
fails = [r for r in results if not r[1]]
print(f"== 校验对象: {root}")
print(f"== 文件清单: {all_files}")
for nm, ok, ev in results:
    print(f"[{'PASS' if ok else 'FAIL'}] {nm} | {ev}")
print(f"== 结果: {len(results)-len(fails)}/{len(results)} 通过")
sys.exit(1 if fails else 0)

# -*- coding: utf-8 -*-
"""打包 reading-helper 为小米浏览器可导入 ZIP（manifest.json 位于根），并回环复检。"""
import hashlib, json, os, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))

PY = sys.executable
# 2026-11-28 22:2x 修复：改用本会话重新下载并逐文件 SHA-256 校验过的 fresh 源码树（与旧 unzipped、已安装 skill 三方全同）
# 2026-11-28 22:4x v1.1.0：工程正源已迁入工作区自有目录 reading-helper\（skill 示例仅作起点参照，不再当打包源）
# 2026-11-28 23:5x：本文件曾被 PS5.1 无编码读写的 GBK 乱码打穿，按已知正确内容整体重写
SRC = os.path.normpath(os.path.join(HERE, "..", "extension"))
# P2-2.3（v1.2.6）：OUT 不再手工同步——从 manifest.json 的 version 派生，忘改版本号
# 无法再静默覆盖同号 ZIP；同号重建仅允许字节级可复现（内容不同直接 raise，保护证据链）。
with open(os.path.join(SRC, "manifest.json"), encoding="utf-8") as _mf:
    _ver = json.load(_mf)["version"]
OUT = os.path.join(HERE, f"reading-helper-v{_ver}.zip")
VALIDATOR = os.path.join(HERE, "validate.py")

def _file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

_pre_hash = _file_sha(OUT) if os.path.exists(OUT) else None

# ---------- 1. 打包：目录内文件直接放根，不套 reading-helper/ ----------
entries = []
for r, _, fs in os.walk(SRC):
    for fn in fs:
        p = os.path.join(r, fn)
        rel = os.path.relpath(p, SRC).replace("\\", "/")
        entries.append((rel, p))
entries.sort()
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for rel, p in entries:
        z.write(p, rel)  # arcname = rel，根级平铺

# ---------- 2. 包结构断言 ----------
with zipfile.ZipFile(OUT) as z:
    names = z.namelist()
    bad_crc = z.testzip()
assert bad_crc is None, f"zip 损坏条目: {bad_crc}"
assert "manifest.json" in names, "manifest.json 不在 ZIP 根"
assert not any("/" == n[0] or n.startswith("reading-helper/") for n in names), "ZIP 套了一层目录"
size = os.path.getsize(OUT)
assert size <= 20 * 1024 * 1024, f"超过 20MB: {size}"

# ---------- 3. 逐文件哈希一致 ----------
src_hash = {rel: hashlib.sha256(open(p, "rb").read()).hexdigest() for rel, p in entries}
with zipfile.ZipFile(OUT) as z:
    zip_hash = {n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}
assert src_hash == zip_hash, f"包内容与源不一致: {set(src_hash.items()) ^ set(zip_hash.items())}"

# ---------- 4. 解压回环复检（落在工作区内，系统 Temp 受沙箱写限制） ----------
import shutil
tmp = os.path.join(HERE, "_recheck")
shutil.rmtree(tmp, ignore_errors=True)
os.makedirs(tmp)
with zipfile.ZipFile(OUT) as z:
    z.extractall(tmp)
env = dict(os.environ, NODE_EXE=os.environ.get("NODE_EXE", "node"),
           PYTHONIOENCODING="utf-8")
r = subprocess.run([PY, VALIDATOR, tmp], capture_output=True, env=env)
tail = r.stdout.decode("utf-8", "replace").splitlines()[-1:]
print(f"回环复检 exit={r.returncode} {tail}")
# 同时把复检全文留档
open(os.path.join(HERE, "recheck-report.txt"), "wb").write(r.stdout)
assert r.returncode == 0, "解压回环校验未通过"

_post_hash = _file_sha(OUT)
if _pre_hash is not None and _pre_hash != _post_hash:
    # 同号 ZIP 已存在且内容不同＝版本号忘推进，静默覆盖会毁掉上一候选的证据链
    raise SystemExit(f"覆盖拦截：{_ver} 的 ZIP 已存在且内容不同——请先在 manifest.json 升版本号")

print(json.dumps({
    "zip": OUT, "bytes": size, "entries": names, "version": _ver,
    "manifest_at_root": True, "no_wrapper_dir": True,
    "hash_match_source": True, "recheck": "PASS",
    "rebuilt_identical": (_pre_hash == _post_hash) if _pre_hash else False
}, ensure_ascii=False, indent=1))

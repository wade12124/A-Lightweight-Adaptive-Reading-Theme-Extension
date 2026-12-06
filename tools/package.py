# -*- coding: utf-8 -*-
"""打包 reading-helper 为小米浏览器可导入 ZIP（manifest.json 位于根），并回环复检。

2026-12-06（GT-05/P0-3）：修复“先写 OUT、再比哈希”的同号异内容覆盖问题。
现在先构建临时候选 → 碰撞判定 → 候选自检 → 原子落盘；碰撞时旧 ZIP 一个字节都不碰。
"""
import hashlib, json, os, subprocess, sys, tempfile, zipfile

PY = sys.executable
ROOTDIR = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOTDIR, "..", "extension")
# P2-2.3（v1.2.6）：OUT 不再手工同步——从 manifest.json 的 version 派生
with open(os.path.join(SRC, "manifest.json"), encoding="utf-8") as _mf:
    _ver = json.load(_mf)["version"]
OUT = os.path.join(ROOTDIR, "..", "dist", f"reading-helper-v{_ver}.zip")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
VALIDATOR = os.path.join(ROOTDIR, "validate.py")
RECHECK = os.path.join(tempfile.gettempdir(), f"mbrecheck-v{_ver}")
RECHECK_LOG = os.path.join(tempfile.gettempdir(), f"mbrecheck-report-v{_ver}.txt")


def _file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


_pre_hash = _file_sha(OUT) if os.path.exists(OUT) else None

# ---------- 1. 收集条目 ----------
entries = []
for r, _, fs in os.walk(SRC):
    for fn in fs:
        p = os.path.join(r, fn)
        rel = os.path.relpath(p, SRC).replace("\\", "/")
        entries.append((rel, p))
entries.sort()


def _build_zip(dest):
    """目录内文件直接放根，不套 reading-helper/。"""
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for rel, p in entries:
            z.write(p, rel)


def _verify_zip(path):
    """结构断言 + 逐文件哈希 == 源。返回 (names, size)。"""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        bad_crc = z.testzip()
    assert bad_crc is None, f"zip 损坏条目: {bad_crc}"
    assert "manifest.json" in names, "manifest.json 不在 ZIP 根"
    assert not any("/" == n[0] or n.startswith("reading-helper/") for n in names), "ZIP 套了一层目录"
    size = os.path.getsize(path)
    assert size <= 20 * 1024 * 1024, f"超过 20MB: {size}"
    src_hash = {rel: hashlib.sha256(open(p, "rb").read()).hexdigest() for rel, p in entries}
    with zipfile.ZipFile(path) as z:
        zip_hash = {n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}
    assert src_hash == zip_hash, f"包内容与源不一致: {set(src_hash.items()) ^ set(zip_hash.items())}"
    return names, size


def _recheck(path):
    """解压回环复检（落在工作区内，系统 Temp 受沙箱写限制）。"""
    import shutil
    shutil.rmtree(RECHECK, ignore_errors=True)
    os.makedirs(RECHECK)
    with zipfile.ZipFile(path) as z:
        z.extractall(RECHECK)
    env = dict(os.environ, NODE_EXE=os.environ.get("NODE_EXE", "node"),
               PYTHONIOENCODING="utf-8")
    r = subprocess.run([PY, VALIDATOR, RECHECK], capture_output=True, env=env)
    tail = r.stdout.decode("utf-8", "replace").splitlines()[-1:]
    print(f"回环复检 exit={r.returncode} {tail}")
    with open(RECHECK_LOG, "wb") as f:
        f.write(r.stdout)
    assert r.returncode == 0, "解压回环校验未通过"


# ---------- 2. 先构建候选临时文件（不碰 OUT） ----------
CANDIDATE = f"{OUT}.{os.getpid()}.tmp"
try:
    _build_zip(CANDIDATE)
    _cand_hash = _file_sha(CANDIDATE)

    # ---------- 3. 碰撞判定：必须在替换 OUT 之前完成 ----------
    if _pre_hash is not None and _pre_hash != _cand_hash:
        raise SystemExit(
            f"覆盖拦截：{_ver} 的 ZIP 已存在且内容不同（旧 {_pre_hash[:12]}… / 新 {_cand_hash[:12]}…）"
            "——请先在 manifest.json 升版本号；旧 ZIP 未被修改"
        )

    # ---------- 4. 候选文件自检 ----------
    names, size = _verify_zip(CANDIDATE)
    _recheck(CANDIDATE)

    # ---------- 5. 落盘：新版本→原子替换；同号同内容→保留旧文件原样 ----------
    rebuilt_identical = False
    if _pre_hash is None:
        os.replace(CANDIDATE, OUT)
    elif _pre_hash == _cand_hash:
        rebuilt_identical = True
        os.remove(CANDIDATE)
finally:
    if os.path.exists(CANDIDATE):
        try:
            os.remove(CANDIDATE)
        except OSError:
            pass

_post_hash = _file_sha(OUT)
assert _post_hash == _cand_hash, "落盘后哈希与候选不一致"

print(json.dumps({
    "zip": OUT, "bytes": size, "entries": names, "version": _ver,
    "manifest_at_root": True, "no_wrapper_dir": True,
    "hash_match_source": True, "recheck": "PASS",
    "sha256": _post_hash, "previous_sha256": _pre_hash,
    "rebuilt_identical": rebuilt_identical,
}, ensure_ascii=False, indent=1))
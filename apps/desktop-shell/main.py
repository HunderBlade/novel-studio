from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

CREATE_NO_WINDOW = 0x08000000


def resolve_repo_root() -> Path:
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        for candidate in (exe_dir.parent.parent, exe_dir.parent, exe_dir):
            if (candidate / "apps" / "server" / "dist" / "index.js").exists():
                return candidate
        return exe_dir
    return Path(__file__).resolve().parents[2]


def find_node_executable() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    for candidate in (
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "nodejs" / "node.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "nodejs" / "node.exe",
    ):
        if candidate.exists():
            return str(candidate)
    return None


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def http_get_json(url: str, timeout: float = 2.0) -> dict | None:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    return None


def http_post_json(url: str, payload: dict | None = None, timeout: float = 3.0) -> bool:
    try:
        body = json.dumps(payload or {}).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


def wait_for_health(url: str, proc: subprocess.Popen | None, timeout_sec: float = 15.0) -> bool:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            return False
        data = http_get_json(f"{url}/api/health", timeout=1.5)
        if data and data.get("status") == "ok":
            return True
        time.sleep(0.25)
    return False


def shutdown_server(url: str, proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    http_post_json(f"{url}/api/system/shutdown", {})
    for _ in range(25):
        if proc.poll() is not None:
            return
        time.sleep(0.2)
    try:
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=CREATE_NO_WINDOW if sys.platform == "win32" else 0,
            check=False,
        )
    except Exception:
        pass


def start_node_server(repo_root: Path, data_dir: Path, port: int) -> subprocess.Popen:
    node_exe = find_node_executable()
    if not node_exe:
        raise RuntimeError("Không tìm thấy Node.js trên máy. Vui lòng cài Node.js >= 22.")
    server_entry = repo_root / "apps" / "server" / "dist" / "index.js"
    if not server_entry.exists():
        raise RuntimeError("Chưa tìm thấy bản build apps/server/dist/index.js. Hãy chạy: pnpm build")

    env = os.environ.copy()
    env["NODE_ENV"] = "production"
    env["PORT"] = str(port)
    env["DATA_DIR"] = str(data_dir)
    kwargs: dict = {
        "cwd": str(repo_root),
        "env": env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
    }
    if sys.platform == "win32":
        kwargs["creationflags"] = CREATE_NO_WINDOW
    return subprocess.Popen([node_exe, str(server_entry)], **kwargs)


def run_smoke_test(repo_root: Path, data_dir: Path) -> int:
    log_path = data_dir / "smoke_error.log"
    proc: subprocess.Popen | None = None
    url = ""
    try:
        import webview  # noqa: F401

        port = find_free_port()
        url = f"http://127.0.0.1:{port}"
        proc = start_node_server(repo_root, data_dir, port)
        if not wait_for_health(url, proc, timeout_sec=15.0):
            raise RuntimeError(f"Server failed /api/health during smoke test (repo_root={repo_root})")
        status = http_get_json(f"{url}/api/system/status")
        if status is None or "hasActiveRuns" not in status:
            raise RuntimeError(f"Unexpected /api/system/status response: {status}")
        if not http_post_json(f"{url}/api/system/shutdown", {}):
            raise RuntimeError("Failed POST /api/system/shutdown")
        proc.wait(timeout=5)
        if proc.returncode != 0:
            raise RuntimeError(f"Server exited with code {proc.returncode}")
        wal_path = data_dir / "novel-studio.db-wal"
        if wal_path.exists() and wal_path.stat().st_size > 0:
            raise RuntimeError(f"WAL file not truncated: {wal_path.stat().st_size} bytes")
        if log_path.exists():
            log_path.unlink(missing_ok=True)
        return 0
    except Exception:
        import traceback

        data_dir.mkdir(parents=True, exist_ok=True)
        log_path.write_text(traceback.format_exc(), encoding="utf-8")
        return 1
    finally:
        if url:
            shutdown_server(url, proc)


class JsBridge:
    def __init__(self) -> None:
        self._window = None
        self._force_close = False

    def attach(self, window) -> None:
        self._window = window

    @property
    def should_force_close(self) -> bool:
        return self._force_close

    def confirm_close(self) -> None:
        self._force_close = True
        if self._window is not None:
            self._window.destroy()


def show_error_dialog(message: str) -> None:
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, message, "novel-studio — Lỗi khởi động", 0x10)
    else:
        print(message, file=sys.stderr)


def resolve_icon_path(repo_root: Path) -> Path | None:
    candidates = [
        repo_root / "packaging" / "icon.ico",
    ]
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.insert(0, Path(meipass) / "packaging" / "icon.ico")
    for p in candidates:
        if p.exists():
            return p
    return None


def main() -> int:
    repo_root = resolve_repo_root()
    data_dir = Path(os.environ.get("DATA_DIR") or (repo_root / "data")).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)

    if "--smoke-test" in sys.argv:
        return run_smoke_test(repo_root, data_dir)

    port = int(os.environ.get("PORT", "4310"))
    url = f"http://127.0.0.1:{port}"
    proc: subprocess.Popen | None = None
    started_server = False

    try:
        import webview

        if not http_get_json(f"{url}/api/health", timeout=1.0):
            proc = start_node_server(repo_root, data_dir, port)
            started_server = True
            if not wait_for_health(url, proc, timeout_sec=15.0):
                raise RuntimeError("Server local không phản hồi sau 15 giây.")

        bridge = JsBridge()
        window = webview.create_window(
            "novel-studio",
            url=url,
            width=1360,
            height=860,
            min_size=(960, 640),
            js_api=bridge,
            background_color="#F4F5F7",
            text_select=True,
        )
        bridge.attach(window)

        def on_closing():
            if bridge.should_force_close:
                return True
            status = http_get_json(f"{url}/api/system/status", timeout=1.0)
            if status and status.get("hasActiveRuns"):
                try:
                    window.evaluate_js(
                        "window.dispatchEvent(new CustomEvent('novel-studio:request-close'));"
                    )
                    return False
                except Exception:
                    return True
            return True

        window.events.closing += on_closing

        storage_dir = data_dir / "webview2-profile"
        storage_dir.mkdir(parents=True, exist_ok=True)
        icon_path = resolve_icon_path(repo_root)
        start_kwargs: dict = {
            "gui": "edgechromium",
            "storage_path": str(storage_dir),
            "private_mode": False,
        }
        if icon_path is not None:
            start_kwargs["icon"] = str(icon_path)
        webview.start(**start_kwargs)
        return 0
    except Exception as exc:
        show_error_dialog(str(exc))
        return 1
    finally:
        if started_server:
            shutdown_server(url, proc)


if __name__ == "__main__":
    raise SystemExit(main())

"""Build a Git checkout and switch the static web root to the finished release."""

import fcntl
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from archive import initialize


def deploy():
    project = Path(__file__).resolve().parents[1]
    root = Path(os.environ.get("ATLAS_WEB_ROOT", "/srv/atlas")).resolve()
    store = Path(os.environ.get("ATLAS_STORE", "/srv/atlas-store")).resolve()
    for generated in ("out", ".next", "node_modules", "public"):
        if any(path.is_relative_to(project / generated) for path in (root, store)):
            raise ValueError("請將部署與持久資料目錄設在網站建置目錄以外。")

    releases = root / "releases"
    releases.mkdir(parents=True, exist_ok=True)
    current = root / "current"
    with (root / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if current.exists() and not current.is_symlink():
            raise ValueError(f"{current} 已存在，請選擇獨立的 ATLAS_WEB_ROOT 或沿用既有版本連結。")
        subprocess.run(["npm", "ci", "--include=dev"], cwd=project, check=True)
        subprocess.run(["npm", "run", "build"], cwd=project, check=True)
        output = project / "out"
        for page in ("index.html", "data/index.html", "docs/index.html"):
            if not (output / page).is_file():
                raise ValueError(f"缺少靜態頁面 {page}")

        published = initialize(store)
        with tempfile.TemporaryDirectory(dir=root) as temp:
            stage = Path(temp) / "site"
            shutil.copytree(output, stage, ignore=lambda directory, _: {"archive"} if Path(directory) == output else set())
            # Expose only the replaceable catalog. Linking the whole published directory
            # would let the static server serve paid files outside the authorization service.
            (stage / "archive").mkdir()
            (stage / "archive" / "catalog.json").symlink_to(published / "catalog.json")
            release = releases / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            stage.rename(release)
            pointer = Path(temp) / "current"
            pointer.symlink_to(release.relative_to(root), target_is_directory=True)
            os.replace(pointer, current)
    print(f"Website: {current}\nArchive: {published}")


if __name__ == "__main__":
    try:
        deploy()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"deploy: {error}")

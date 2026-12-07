"""Install the Atlas HTTP site on an Ubuntu Nginx host."""

import argparse
import fcntl
import ipaddress
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def install(web_root, nginx_dir=Path("/etc/nginx")):
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+", str(web_root)):
        raise ValueError("請指定由英數、斜線、連字號、底線或點組成的網站絕對路徑。")
    current = web_root / "current"
    if not (current / "index.html").is_file():
        raise ValueError(f"找不到 {current}/index.html，請先執行網站部署指令。")
    site = nginx_dir / "sites-available/atlas"
    enabled = nginx_dir / "sites-enabled/atlas"
    if site.is_symlink() or (os.path.lexists(enabled) and enabled.resolve() != site):
        raise ValueError(f"請確認 {site} 是一般檔案，且 {enabled} 指向該檔案。")
    config = Path(__file__).with_name("atlas.conf").read_text(encoding="utf-8")
    config = config.replace("/srv/atlas/current", str(current))

    with (nginx_dir / ".atlas-install.lock").open("a") as lock, tempfile.TemporaryDirectory(dir=site.parent) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)
        candidate = Path(tmp) / "atlas"
        candidate.write_text(config, encoding="utf-8")
        candidate.chmod(0o644)
        backup = None
        if site.exists() and site.read_bytes() != candidate.read_bytes():
            backup = site.with_name("atlas.bak-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
            shutil.copy2(site, backup)
            print(f"原設定備份 {backup}")
        created = not site.exists()
        linked = not enabled.is_symlink()
        os.replace(candidate, site)
        try:
            if linked:
                enabled.symlink_to(site)
            subprocess.run(["nginx", "-t"], check=True)
            subprocess.run(["systemctl", "reload", "nginx"], check=True)
        except (OSError, subprocess.CalledProcessError):
            if linked and enabled.is_symlink() and enabled.resolve() == site:
                enabled.unlink()
            if backup:
                os.replace(backup, site)
            elif created:
                site.unlink()
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ip", nargs="?", type=ipaddress.ip_address, help="選填，僅用於顯示訪問網址")
    parser.add_argument("--web-root", type=Path, default=Path("/srv/atlas"))
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("請使用 sudo 安裝 Nginx 站台設定。")
    try:
        install(args.web_root)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Atlas Nginx: {error}")
    host = args.ip or "127.0.0.1"
    if isinstance(host, ipaddress.IPv6Address):
        host = f"[{host}]"
    print(f"http://{host}:10443/")

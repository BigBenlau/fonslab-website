"""Install the Atlas HTTPS site on an Ubuntu Nginx host."""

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


def ensure_certificate(directory, ip):
    cert = directory / "atlas.crt"
    key = directory / "atlas.key"
    if not directory.exists():
        # Only expose a complete key/certificate pair, even after interruption.
        with tempfile.TemporaryDirectory(dir=directory.parent) as tmp:
            pair = Path(tmp) / "pair"
            pair.mkdir(mode=0o700)
            subprocess.run([
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256",
                "-days", "365", "-subj", f"/CN={ip}", "-addext", f"subjectAltName=IP:{ip}",
                "-addext", "basicConstraints=critical,CA:FALSE", "-addext", "extendedKeyUsage=serverAuth",
                "-keyout", pair / key.name, "-out", pair / cert.name,
            ], check=True)
            (pair / key.name).chmod(0o600)
            pair.rename(directory)
    if not cert.is_file() or not key.is_file():
        raise ValueError(f"請檢查 {directory} 內的 atlas.crt 和 atlas.key。")
    subprocess.run(["openssl", "verify", "-trusted", cert, "-partial_chain", "-verify_ip", ip, cert], check=True)
    subprocess.run(["openssl", "x509", "-in", cert, "-noout", "-fingerprint", "-sha256", "-enddate"], check=True)


def install(ip, web_root, nginx_dir=Path("/etc/nginx")):
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+", str(web_root)):
        raise ValueError("請指定由英數、斜線、連字號、底線或點組成的網站絕對路徑。")
    current = web_root / "current"
    if not (current / "index.html").is_file():
        raise ValueError(f"找不到 {current}/index.html，請先執行網站部署指令。")
    site = nginx_dir / "sites-available/atlas"
    enabled = nginx_dir / "sites-enabled/atlas"
    if site.is_symlink() or (os.path.lexists(enabled) and enabled.resolve() != site):
        raise ValueError(f"請確認 {site} 是一般檔案，且 {enabled} 指向該檔案。")
    tls = nginx_dir / "atlas-tls"
    config = Path(__file__).with_name("atlas.conf").read_text(encoding="utf-8")
    config = config.replace("/srv/atlas/current", str(current)).replace("/etc/nginx/atlas-tls", str(tls))

    with (nginx_dir / ".atlas-install.lock").open("a") as lock, tempfile.TemporaryDirectory(dir=site.parent) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)
        ensure_certificate(tls, ip)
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
    parser.add_argument("ip", type=ipaddress.ip_address, help="網站訪客實際使用的 IPv4 或 IPv6")
    parser.add_argument("--web-root", type=Path, default=Path("/srv/atlas"))
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("請使用 sudo 安裝 Nginx 站台設定。")
    try:
        install(str(args.ip), args.web_root)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Atlas Nginx: {error}")
    host = f"[{args.ip}]" if args.ip.version == 6 else str(args.ip)
    print(f"https://{host}:10443/")

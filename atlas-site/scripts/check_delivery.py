"""Read-only checks for an Atlas site and its own archive, with no redirect following."""

import argparse
import hashlib
import json
import os
import re
from http.client import HTTPSConnection, HTTPConnection
from urllib.parse import urlsplit


def require(condition, message):
    if not condition:
        raise ValueError(message)


def probe(address, statuses, *, session=False, private=False, token=None, full_hash=None):
    url = urlsplit(address)
    local = url.scheme == "http" and url.hostname == "127.0.0.1"
    require((url.scheme == "https" or local) and url.hostname and not (url.username or url.password
            or url.query or url.fragment), "Use HTTPS without credentials or query parameters")
    conn = (HTTPConnection if local else HTTPSConnection)(url.hostname, url.port, timeout=30)
    headers = {} if session or full_hash else {"Range": "bytes=0-0"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        conn.request("GET", url.path, headers=headers)
        response = conn.getresponse()
        require(response.status in statuses, f"{url.hostname} {url.path} returned HTTP {response.status}")
        if private:
            require("no-store" in response.getheader("Cache-Control", "").lower(), "Missing no-store")
        if url.path == "/archive/catalog.json":
            require("application/json" in response.getheader("Content-Type", ""), "Expected public JSON catalog")
        if not token and not session:
            response.read(4096)
        if session:
            require(json.loads(response.read(2048)) == {"user": None}, "Unexpected account proxy reply")
        if full_hash:
            digest = hashlib.sha256()
            for chunk in iter(lambda: response.read(1024*1024), b""):
                digest.update(chunk)
            require(digest.hexdigest() == full_hash, "ZIP checksum mismatch")
        elif token:
            require(response.read(2) and response.getheader("Content-Range","").startswith("bytes 0-0/"),
                    "Range response is missing")
    finally:
        conn.close()


def check_delivery(site, data, resource, legacy=(), *, token=None, checksum=None):
    for origin in (site, data):
        require(not urlsplit(origin).path, "Use origins without trailing slashes")
    require(re.fullmatch(r"[a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+/[0-9TZ_-]+/[a-zA-Z0-9_-]+\.zip", resource),
            "Pass a relative ZIP path from catalog.json")
    probe(site + "/access/session", (200,), session=True, private=True)
    probe(data + "/archive/catalog.json", (200,206))
    url = data + "/archive/" + resource
    probe(url, (401,403), private=True)
    probe(url.rsplit("/",1)[0] + "/manifest.json", (401,403), private=True)
    probe(data + "/_atlas_files/" + resource, (403,404))
    for old in legacy:
        probe(old, (401,403,404,410))
    # Never forward a bearer token to a legacy hostname or follow a redirect.
    if token:
        probe(url, (206,), token=token, private=True)
        if checksum:
            probe(url, (200,), token=token, full_hash=checksum, private=True)
    elif checksum:
        raise ValueError("Full verification requires a token")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", required=True)
    parser.add_argument("--data", required=True)
    parser.add_argument("--resource", required=True)
    parser.add_argument("--legacy", action="append", default=[])
    parser.add_argument("--paid", action="store_true", help="Check a byte range using ATLAS_TOKEN")
    parser.add_argument("--sha256", help="Also stream the full ZIP and verify this SHA-256")
    args = parser.parse_args()
    token = os.getenv("ATLAS_TOKEN") if args.paid else None
    if args.paid and not token:
        parser.error("Set ATLAS_TOKEN for the selected network")
    check_delivery(args.site, args.data, args.resource, args.legacy, token=token, checksum=args.sha256)
    print("Atlas checks passed", "with paid range" if token else "for anonymous requests",
          "and verified ZIP" if args.sha256 else "", "· legacy URLs checked", len(args.legacy))

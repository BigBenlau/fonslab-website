"""Loopback-only preview of the exported website with a separate, private test account DB."""

from argparse import ArgumentParser
from pathlib import Path

from flask import abort, send_file

from .server import create_app
from .store import PROJECT


def preview(port, store, database):
    root = PROJECT / "out"
    if not (root / "index.html").is_file():
        raise ValueError("Run npm run build before starting the preview")
    app = create_app(local=True, origin=f"http://127.0.0.1:{port}", database=database,
                     published=Path(store) / "published", accelerated=False)

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def page(path):
        # Keep the static fallback separate from every protected route, even if a file
        # with a matching path accidentally appears in the export directory.
        if path.split("/")[0] in ("archive", "access", "_atlas_files"):
            abort(404)
        target = root / path
        if target.is_dir():
            target = target / "index.html"
        if not target.is_relative_to(root) or target.resolve() != target or not target.is_file():
            abort(404)
        return send_file(target)

    return app


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--port", type=int, default=3000)
    default = PROJECT / "outputs" / "member-preview"
    parser.add_argument("--store", type=Path, default=default / "store")
    parser.add_argument("--db", type=Path, default=default / "accounts.sqlite3")
    args = parser.parse_args()
    preview(args.port, args.store, args.db).run(host="127.0.0.1", port=args.port, use_reloader=False)

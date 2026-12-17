"""Optional local Playwright checks. Run after npm run build, with no remote archive configured."""

from argparse import ArgumentParser
from contextlib import contextmanager
import json
import logging
import os
from pathlib import Path
import socket
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from access.preview import preview
from access.store import confirm_payment, connect, issue_code, revoke
from scripts import archive


@contextmanager
def local_site(store):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = make_server("127.0.0.1", port, preview(port, store, store/"db.sqlite3"), threaded=True)
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def check(engine, screenshots, axe):
    with TemporaryDirectory() as work, sync_playwright() as pw:
        store = Path(work)
        archive.initialize(store)
        with local_site(store) as origin:
            browser = getattr(pw, engine).launch()
            page = browser.new_page(reduced_motion="reduce", accept_downloads=True)
            # Never use a production service or transmit the temporary test credentials.
            page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin+"/") else r.abort())
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.set_default_timeout(8000)
            routes = ["", "about/", "docs/", "guide/", "data/"] + [
                f"datasets/{d['network']}/{d['id']}/" for d in archive.DATASETS
            ]

            def shot(label):
                if screenshots:
                    screenshots.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=screenshots/(engine+"-"+label+".png"), animations="disabled")

            def width(w):
                page.set_viewport_size({"width":w, "height":900 if w >= 768 else 844})
                page.wait_for_timeout(55)
                actual = page.evaluate("document.documentElement.scrollWidth")
                assert actual <= w, (page.url, w, actual)

            def scan():
                if axe:
                    page.add_script_tag(path=ROOT/"node_modules/axe-core/axe.min.js")
                    violations = page.evaluate("""async () => (await axe.run(document, {runOnly: {
                      type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']
                    }})).violations.map(v=>[v.id,v.nodes[0].target])""")
                    assert not violations, (page.url, violations)

            try:
                for lang in ("", "zh/"):
                    for route in routes:
                        page.goto(origin+"/"+lang+route)
                        page.evaluate("document.fonts.ready")
                        page.wait_for_timeout(150)
                        expect(page.locator("main h1")).to_have_count(1)
                        for w in (1440, 1024, 881, 768, 390, 320):
                            width(w)
                            if w in (1440,390):
                                scan()
                                if route in ("", "about/", "data/"):
                                    shot((lang or "en/")[:-1]+"-"+(route[:-1] or "home")+"-"+str(w))
                        if route == "data/":
                            expect(page.locator(".catalog-state")).to_be_visible()
                            expect(page.locator(".access-notice")).to_have_count(0)
                        if not route:
                            page.locator(".nav-toggle").click()
                            expect(page.locator("#main-nav")).to_be_visible()
                            page.keyboard.press("Escape")
                            expect(page.locator("#main-nav")).to_be_hidden()
                            page.locator(".language-switch summary").click()
                            page.locator(".language-switch a:not([aria-current])").click()
                            expect(page.locator("html")).to_have_attribute("lang", "en" if lang else "zh-Hant")
                print(engine, "26 routes × 6 widths passed")
                fixtures = ROOT/"tests/fixtures"
                info = archive.publish(store, fixtures/"blocks.jsonl", archive.read_json(fixtures/"blocks.json"))
                page.goto(origin+"/zh/data/?network=ethereum&dataset=blocks#main")
                expect(page.locator(".file-row")).to_have_count(1)
                width(390)
                page.locator(".filter-toggle").click()
                expect(page.locator("input[name=since]")).to_be_visible()
                page.locator(".filter-toggle").click()
                page.locator(".access-notice .button").click()
                page.locator(".member-actions button").first.click()
                mail = "local-test@example.test"
                password = os.urandom(24).hex()
                page.fill("dialog [name=email]", mail)
                page.fill("dialog [name=password]", password)
                page.locator("dialog form button").last.click()
                account = page.locator("dialog code").inner_text()
                with connect(store/"db.sqlite3") as db:
                    code = issue_code(db,mail,"verify")
                page.fill("dialog input[name=code]", code)
                page.locator("dialog form button.primary").click()
                page.locator(".request-access").click()
                expect(page.locator("dialog [data-network=ethereum] strong")).to_have_text("申請已提交")
                with connect(store/"db.sqlite3") as db:
                    confirm_payment(db,account,mail,"SYNTHETIC-TEST","ethereum",None)
                page.locator(".member-actions button").first.click()
                expect(page.locator("dialog .member-active")).to_have_count(1)
                page.locator("dialog .member-close").click()
                page.locator(".archive-count input").last.check()
                # Switching to another inventory view must not drop a hidden selection.
                page.select_option("select[name=dataset]", "receipts")
                expect(page.locator(".file-row")).to_have_count(0)
                expect(page.locator(".selection-bar strong").first).to_contain_text("1")
                page.select_option("select[name=dataset]", "blocks")
                expect(page.locator(".file-row input:checked")).to_have_count(1)
                page.locator(".language-switch summary").click()
                page.locator(".language-switch a[hreflang=en]").click()
                expect(page.locator(".file-row input:checked")).to_have_count(1)
                assert "network=ethereum&dataset=blocks#main" in page.url
                for w in (320,390,768,881,1024,1440):
                    width(w)
                scan()
                with page.expect_download() as download:
                    page.locator(".file-row button.primary").click()
                assert download.value.suggested_filename == info["fileName"]
                with download.value.path().open("rb") as file:
                    assert archive.sha256(file) == info["sha256"]
                with connect(store/"db.sqlite3") as db:
                    revoke(db,account,"ethereum")
                page.reload()
                expect(page.locator(".file-row input")).to_be_disabled()
                expect(page.locator(".member-grants:visible strong").first).to_have_text("Access revoked")
                assert not errors, errors
                print(engine, "registration, mailbox verification, request, payment, selection, ZIP and revocation passed")
            except Exception:
                shot("failure")
                raise
            finally:
                browser.close()


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    args = ArgumentParser()
    args.add_argument("--engine", choices=["chromium", "webkit", "firefox"], default="chromium")
    args.add_argument("--screenshots", type=Path)
    args.add_argument("--axe",action="store_true")
    options = args.parse_args()
    check(options.engine, options.screenshots, options.axe)

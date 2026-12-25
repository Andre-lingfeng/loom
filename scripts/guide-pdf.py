"""Print the existing handbook on a running local Loom server. No remote fonts."""

import os
import shutil
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

base = os.getenv("E2E_BASE", "http://127.0.0.1:3000").rstrip("/")
url = urlsplit(base)
if url.scheme != "http" or url.hostname not in {"127.0.0.1", "localhost", "::1"} or url.path:
    raise ValueError("Expected a local Loom server root")
out = Path("out/loom-web-guide.pdf")
out.parent.mkdir(exist_ok=True)
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(
        executable_path=os.getenv("CHROME_PATH") or shutil.which("chromium")
    )
    page = browser.new_page(service_workers="block")

    def local_only(route):
        if route.request.method == "GET" and route.request.url.startswith(base + "/"):
            return route.continue_()
        return route.abort()

    page.route("**/*", local_only)
    page.emulate_media(media="print")
    if not page.goto(base + "/guide", timeout=60000).ok:
        raise RuntimeError("Guide unavailable")
    page.evaluate("document.fonts.ready")
    assert page.locator(".lh-unit").count() == 4 and page.locator("article").count() == 8
    page.pdf(
        path=out,
        format="A4",
        prefer_css_page_size=True,
        print_background=True,
        tagged=True,
        outline=True,
    )
    browser.close()
print("Printed", out)

"""Check a rendered site with Python 3. Run from the repository root.

    python3 _checks/verify_site.py https://zhuxy-cs.github.io/
    python3 _checks/verify_site.py http://localhost:4000/

Reads only the site's static resources. No analytics or external links are called.
"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen


class Document(HTMLParser):
    def __init__(self, data):
        super().__init__()
        self.tags = []
        self.feed(data.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def elements(self, name):
        return [attrs for tag, attrs in self.tags if tag == name]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(path):
    url = urljoin(origin, path)
    if not path.endswith(".mp4"):
        url += "?check=" + stamp
    headers = {"Cache-Control": "no-cache", "DNT": "1"}
    # Avoid downloading full demo videos or posters during link checks.
    if path.endswith((".mp4", ".pdf")):
        headers["Range"] = "bytes=0-15"
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers=headers), timeout=30) as response:
                return response.read(16) if "Range" in headers else response.read()
        except OSError as error:
            if attempt == 2:
                raise RuntimeError(f"Could not load {path}: {error}") from error
            time.sleep(attempt + 1)


def verify_document(path):
    doc = Document(fetch(path))
    ids = [tag["id"] for _, tag in doc.tags if tag.get("id")]
    check(len(ids) == len(set(ids)), f"{path} has duplicate IDs")
    check(len(doc.elements("h1")) == 1, f"{path} should have one main heading")
    for link in doc.elements("a"):
        href = link.get("href", "")
        if href.startswith("#") and len(href) > 1:
            check(href[1:] in ids, f"{path} has a missing target {href}")
    meta = {m["name"]: m.get("content") for m in doc.elements("meta") if m.get("name")}
    check(meta.get("description"), f"{path} is missing its description")
    if path.startswith("/publication/"):
        for field in ("title", "author", "publication_date", "doi"):
            check(meta.get("citation_" + field), f"{path} lacks citation {field}")
        check(re.fullmatch(r"10\.\d+/\S+", meta["citation_doi"]), f"{path} has an invalid DOI")
        check("citation" in ids, f"{path} lacks its citation section")
    for video in doc.elements("video"):
        check(video.get("preload") == "none" and video.get("poster"), f"{path} video loading")
    return doc


def verify_asset(path):
    data = fetch(path)
    if path.endswith(".pdf"):
        check(data.startswith(b"%PDF"), f"Invalid PDF at {path}")
    elif path.endswith(".mp4"):
        check(data[4:8] == b"ftyp", f"Invalid MP4 at {path}")
    else:
        check(data == Path(path.lstrip("/")).read_bytes(), f"Different content for {path}")


def verify_site():
    home = verify_document("/")
    anchors = [urlsplit(a["href"]) for a in home.elements("a") if a.get("href")]
    local = [a for a in anchors if not a.netloc or a.netloc == urlsplit(origin).netloc]
    paths = sorted({a.path for a in local if a.path.startswith(("/publication/", "/projects/"))})
    check(any(p.startswith("/publication/") for p in paths), "No publications linked")
    check(any(p.startswith("/projects/") for p in paths), "No projects linked")
    with ThreadPoolExecutor(max_workers=4) as pool:
        pages = dict(zip(paths, pool.map(verify_document, paths)))
        pages["/"] = home
        for link in local:
            if link.fragment and link.path in pages:
                check(any(attrs.get("id") == link.fragment for _, attrs in pages[link.path].tags),
                      f"Broken link {link.geturl()}")

        print(f"Checked {len(pages)} pages and linked sections.", flush=True)
        assets = {a.path for a in local if a.path.endswith(".pdf")}
        check(any(p.startswith("/files/") for p in assets), "CV missing")
        for page in pages.values():
            for tag, attr in page.tags:
                if tag == "img":
                    check("alt" in attr, f"Missing alt text on {attr.get('src')}")
                for field in ("src", "poster", "data-map", "data-regions"):
                    url = urlsplit(attr.get(field, ""))
                    if url.path.startswith(("/assets/", "/images/", "/videos/")) and (
                        not url.netloc or url.netloc == urlsplit(origin).netloc
                    ):
                        assets.add(url.path)
        checks = [pool.submit(verify_asset, path) for path in sorted(assets)]
        failures = []
        for result in as_completed(checks):
            try:
                result.result()
            except (ValueError, OSError, RuntimeError) as error:
                failures.append(str(error))
        check(not failures, "\n".join(failures))

    images = {urlsplit(img["src"]).path for img in home.elements("img")}
    size = sum(Path(src.lstrip("/")).stat().st_size for src in images)
    views = {b["data-view"] for b in home.elements("button") if "data-view" in b}
    check({"world", "US", "CN", "CA"} <= views, "Missing one of the map views")
    regions = json.loads(Path("assets/data/reader-regions.json").read_text())
    check(Counter(code[:2] for code in regions) == {"US": 51, "CA": 13, "CN": 31},
          "Unexpected subdivision counts")
    for code, (name, lon, lat, outline) in regions.items():
        check(name and -180 <= lon <= 180 and -90 <= lat <= 90, f"Invalid position for {code}")
        check(outline.startswith("M") and outline.endswith("Z"), f"Invalid boundary for {code}")
    print(f"Verified {len(pages)} pages, {len(assets)} resources and {len(regions)} subdivisions.")
    print(f"Homepage uses {len(images)} distinct images totaling {size:,} bytes.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Pass the site root URL, for example https://zhuxy-cs.github.io/")
    stamp = str(int(time.time()))
    origin = sys.argv[1]
    verify_site()

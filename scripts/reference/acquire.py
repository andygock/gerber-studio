"""Download official reference inputs locally; do not redistribute without checking rights."""

import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlparse
from urllib.request import urlopen
import zipfile

root = Path(__file__).resolve().parents[2] / "tests/fixtures/official"
root.mkdir(parents=True, exist_ok=True)
downloads = root / "downloads"
downloads.mkdir(exist_ok=True)
page_url = "https://www.ucamco.com/en/guest/downloads/gerber-format"
html = urlopen(page_url, timeout=60).read().decode()
links = re.findall(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', html, flags=re.S)
records = []
for key, suffix in [
    ("PEG", ".ebnf"),
    ("Test files", ".zip"),
    ("Revision 2026.05", ".pdf"),
]:
    matches = [
        (href, label)
        for href, label in links
        if key.lower() in re.sub("<[^>]+>", "", label).lower() and suffix in href
    ]
    if not matches:
        raise RuntimeError(f"Official download link missing: {key}")
    url = urljoin(page_url, matches[0][0])
    if urlparse(url).hostname != "www.ucamco.com":
        raise RuntimeError("Unexpected official download host")
    data = urlopen(url, timeout=60).read()
    name = Path(urlparse(url).path).name
    (downloads / name).write_bytes(data)
    record = {
        "name": name,
        "url": url,
        "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "retrieved_at": "2026-10-11",
        "redistribution": "Not granted/assessed; download ignored by Git",
    }
    if suffix == ".zip":
        with zipfile.ZipFile(downloads / name) as archive:
            # Inventory only: never extract untrusted paths.
            record["entries"] = [
                {
                    "name": item.filename,
                    "bytes": item.file_size,
                    "crc32": f"{item.CRC:08x}",
                }
                for item in archive.infolist()
            ]
    records.append(record)
(root / "inventory.json").write_text(
    json.dumps({"source": page_url, "revision": "2026.05", "files": records}, indent=2)
    + "\n",
    encoding="utf-8",
    newline="\n",
)
print(
    f"Acquired {len(records)} official resources; inventory saved, downloads excluded from Git"
)

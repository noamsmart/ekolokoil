#!/usr/bin/env python3
"""Restore the audited binary website assets from the public origin."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from urllib.request import urlopen
import csv
import hashlib
import os
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://ekolokoil.com/"
MANIFEST = ROOT / "manifests" / "binary-assets.tsv"

def check(path, size, expected):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == expected

def restore(row):
    rel = PurePosixPath(row["path"])
    if rel.parts[:1] != ("web",) or ".." in rel.parts:
        raise ValueError(f"Invalid path: {rel}")
    dest = ROOT.joinpath(*rel.parts)
    if not dest.resolve().is_relative_to(ROOT / "web"):
        raise ValueError(f"Path escapes web directory: {rel}")
    expected = row["sha256"]
    size = int(row["bytes"])
    if check(dest, size, expected):
        return f"Verified {rel}"
    dest.parent.mkdir(parents=True, exist_ok=True)
    url = BASE + quote("/".join(rel.parts[1:]), safe="/")
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as out:
            tmp = Path(out.name)
            with urlopen(url, timeout=30) as reply:
                total = 0
                while chunk := reply.read(65536):
                    total += len(chunk)
                    if total > size:
                        raise ValueError(f"Unexpected size for {rel}")
                    out.write(chunk)
        if not check(tmp, size, expected):
            raise ValueError(f"Checksum mismatch: {rel}")
        os.replace(tmp, dest)
        return f"Restored {rel}"
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)

def main():
    with MANIFEST.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle, delimiter="\t"))
    with ThreadPoolExecutor(max_workers=4) as pool:
        for result in pool.map(restore, rows):
            print(result)

if __name__ == "__main__":
    main()

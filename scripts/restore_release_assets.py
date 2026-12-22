#!/usr/bin/env python3
"""Restore the verified Ekoloko asset Release onto a checked-out source revision.

Preserve every tracked path (current Git supplies the authoritative overlay).
Refuse to overwrite differing untracked/local files. No network access is used.
"""
from pathlib import Path, PurePosixPath
import argparse
import csv
import hashlib
import os
import re
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]

def digest(path):
    with Path(path).open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()

def safe_destination(name):
    rel = PurePosixPath(name)
    if rel.is_absolute() or rel.parts[:1] != ("web",) or ".." in rel.parts:
        raise ValueError(f"Unsafe archive member: {name}")
    dest = ROOT.joinpath(*rel.parts)
    if not dest.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError(f"Archive member escapes repository: {name}")
    if any(p.is_symlink() for p in [dest, *dest.parents] if p != ROOT.parent):
        raise ValueError(f"Symlink in destination: {name}")
    return dest

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("downloads", type=Path, help="Directory containing the named GitHub Release attachments")
    args = ap.parse_args()
    downloads = args.downloads.resolve()
    checks = {}
    for line in (downloads / "SHA256SUMS").read_text().splitlines():
        sha, name = line.split("  ", 1)
        if not re.fullmatch(r"[0-9a-f]{64}", sha) or PurePosixPath(name).name != name:
            raise ValueError("Invalid release checksum manifest")
        p = downloads / name
        if digest(p) != sha:
            raise ValueError(f"Release attachment checksum mismatch: {name}")
        checks[name] = sha
    expected = {}
    for manifest in ("asset-checksums.tsv", "website-binary-checksums.tsv"):
        if manifest not in checks:
            raise ValueError(f"Missing verified file manifest: {manifest}")
        with (downloads / manifest).open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f, delimiter="\t"):
                name = row["path"]; safe_destination(name)
                archive = row["archive"]
                if archive not in checks or not archive.endswith(".tar.gz") or name in expected:
                    raise ValueError(f"Invalid or duplicate file manifest row: {name}")
                expected[name] = (archive, int(row["bytes"]), row["sha256"])
    tracked = set(subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0"))
    seen = set(); restored = preserved = existing = 0
    for archive in sorted({v[0] for v in expected.values()}):
        with tarfile.open(downloads / archive, "r|gz") as tar:
            for member in tar:
                name = member.name
                if not member.isfile() or name not in expected or name in seen:
                    raise ValueError(f"Unexpected archive member: {name}")
                expected_archive, size, sha = expected[name]
                if expected_archive != archive or member.size != size:
                    raise ValueError(f"Unexpected archive member size: {name}")
                dest = safe_destination(name)
                # A checked-out source revision always wins over older archive contents.
                keep = name in tracked
                if keep:
                    preserved += 1
                elif dest.exists():
                    if not dest.is_file() or dest.stat().st_size != size or digest(dest) != sha:
                        raise ValueError(f"Refusing to overwrite differing local file: {name}")
                    existing += 1
                    keep = True
                tmp = None
                try:
                    h = hashlib.sha256()
                    with tar.extractfile(member) as src:
                        if keep:
                            while chunk := src.read(65536):
                                h.update(chunk)
                        else:
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as out:
                                tmp = Path(out.name)
                                while chunk := src.read(65536):
                                    h.update(chunk); out.write(chunk)
                    if h.hexdigest() != sha:
                        raise ValueError(f"Extracted file checksum mismatch: {name}")
                    if tmp is not None:
                        if tmp.stat().st_size != size:
                            raise ValueError(f"Extracted file size mismatch: {name}")
                        os.chmod(tmp, 0o644)
                        os.replace(tmp, dest)
                        restored += 1
                    seen.add(name)
                finally:
                    if tmp is not None:
                        tmp.unlink(missing_ok=True)
    if seen != set(expected):
        raise ValueError("Missing archived files")
    print(f"Verified {len(seen)} asset members; restored {restored}, preserved {preserved} tracked paths, already present {existing}.")

if __name__ == "__main__":
    main()

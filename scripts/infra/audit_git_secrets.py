#!/usr/bin/env python3
"""Scan reachable Git blobs without printing credential values. Does not rewrite history."""
import json
import re
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args])


def findings(text, path):
    hits = set()
    if re.search(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----", text):
        hits.add("private_key")
    if re.search(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b", text):
        hits.add("aws_access_key_id")
    if re.search(r"\bGOCSPX-[\w-]{20,}", text):
        hits.add("google_oauth_client_secret")
    if re.search(r"\bgh[pousr]_[A-Za-z0-9]{30,}", text):
        hits.add("github_token")
    if ".env" in path or path.endswith("database.yml"):
        for line in text.splitlines():
            m = re.match(r"\s*([\w]*?(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY)[\w]*)\s*[:=]\s*(.+)", line, re.I)
            if m:
                value = m[2].strip().strip('"\'')
                if value and not any(marker in value for marker in ["${", "ENV[", "ENV.fetch", "<%=", "CHANGE_ME", "example", "placeholder"]):
                    hits.add("assignment:" + m[1])
    return sorted(hits)


def main():
    objects = git("rev-list", "--objects", "--all").decode().splitlines()
    candidates = []
    for item in objects:
        parts = item.split(" ", 1)
        if len(parts) != 2:
            continue
        oid, path = parts
        if path.endswith((".png", ".jpg", ".jpeg", ".pdf", ".lock", ".svg", ".enc")):
            continue
        candidates.append((oid, path))
    request = "".join(oid + "\n" for oid, _ in candidates).encode()
    sizes = subprocess.check_output(["git", "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], input=request).decode().splitlines()
    blobs = [(oid, path) for (oid, path), meta in zip(candidates, sizes) if meta.split()[1] == "blob" and int(meta.split()[2]) <= 2_000_000]
    raw = subprocess.check_output(["git", "cat-file", "--batch"], input="".join(oid + "\n" for oid, _ in blobs).encode())
    offset = 0
    result = []
    for oid, path in blobs:
        newline = raw.index(b"\n", offset)
        size = int(raw[offset:newline].split()[-1])
        data = raw[newline + 1:newline + 1 + size]
        offset = newline + 1 + size + 1
        try:
            text = data.decode()
        except UnicodeDecodeError:
            continue
        hits = findings(text, path)
        if hits:
            commit = git("log", "--all", "-1", "--format=%h", "--find-object=" + oid).decode().strip()
            result.append({"path": path, "blob": oid[:12], "example_commit": commit, "kinds": hits})
    print(json.dumps({"scope": "all locally reachable refs; blobs <= 2 MB; encrypted/binary files excluded", "scanned_blobs": len(blobs), "findings": result}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

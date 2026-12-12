"""Scan the Git index for credential formats and files that must stay local."""

import re
import subprocess
import sys
from pathlib import PurePosixPath

patterns = {
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "GitHub token": rb"\b(?:github_pat_|gh[pousr]_)[a-zA-Z0-9_]{20,}\b",
    "AWS access key": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "bearer token literal": rb"(?i)bearer [A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}",
    "credential URL": rb"(?i)https?://[^/\s:'\"]+:[^/@\s'\"]+@[^/\s]+",
}
forbidden = {".wgt", ".p12", ".pfx", ".pem", ".key", ".pwd"}
paths = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
issues = 0

for name in filter(None, paths):
    path = PurePosixPath(name)
    if path.suffix.lower() in forbidden or path.name in {"profiles.xml", "dashboard-config.json"} or path.name.startswith(".env"):
        print(f"{name}: local signing material, environment or runtime configuration")
        issues += 1
        continue
    data = subprocess.check_output(["git", "show", ":" + name])
    for label, pattern in patterns.items():
        if re.search(pattern, data):
            print(f"{name}: detected {label}")
            issues += 1

if issues:
    sys.exit(1)
print(f"Checked {len(paths) - 1} tracked files. No blocked credential patterns or file types.")

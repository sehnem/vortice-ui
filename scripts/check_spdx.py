# SPDX-License-Identifier: LicenseRef-Proprietary
"""Every source file states its license in its first lines."""

import sys
from pathlib import Path

TAG = "SPDX-License-Identifier: LicenseRef-Proprietary"
SUFFIXES = {".py", ".rs", ".ts", ".tsx", ".toml", ".yml", ".yaml", ".cjs"}


def main(paths: list[str]) -> int:
    bad = [
        p
        for p in paths
        if Path(p).suffix in SUFFIXES
        and TAG not in "".join(Path(p).read_text().splitlines(True)[:3])
    ]
    for p in bad:
        print(f"{p}: missing '{TAG}' in its first lines")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

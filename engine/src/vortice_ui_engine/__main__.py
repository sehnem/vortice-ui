# SPDX-License-Identifier: LicenseRef-Proprietary
"""Run the engine on this process's stdio.

The protocol owns file descriptor 1; anything else that writes to stdout (a library's
print) is sent to stderr instead, so it can never corrupt a frame.
"""

from __future__ import annotations

import os
import sys

from .server import serve


def main() -> None:
    protocol_out = os.fdopen(os.dup(1), "wb", buffering=0)
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    serve(sys.stdin.buffer, protocol_out)


if __name__ == "__main__":
    main()

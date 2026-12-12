# SPDX-License-Identifier: AGPL-3.0-or-later
"""Validate recorded-clock timezone beliefs without changing any timestamps."""

import re
from datetime import timedelta, timezone
from zoneinfo import ZoneInfo


def validate_zone(name: str) -> None:
    match = re.fullmatch(r"UTC([+-])(\d{2}):(\d{2})", name)
    if match:
        hours, minutes = int(match[2]), int(match[3])
        if minutes >= 60:
            raise ValueError("UTC offset minutes must be below 60")
        timezone(timedelta(hours=hours, minutes=minutes) * (-1 if match[1] == "-" else 1))
    else:
        ZoneInfo(name)

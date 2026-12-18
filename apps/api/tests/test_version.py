"""The version shown in Settings > General matches the newest CHANGELOG release."""
import re
from pathlib import Path

import pytest

from app.core.version import RELEASED, VERSION

CHANGELOG = Path(__file__).resolve().parents[3] / "CHANGELOG.md"


@pytest.mark.skipif(not CHANGELOG.exists(), reason="CHANGELOG.md is not in this checkout")
def test_version_matches_newest_release():
    heading = re.search(r"^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})\s*$", CHANGELOG.read_text(), re.M)
    assert heading, "CHANGELOG.md needs a '## X.Y.Z - YYYY-MM-DD' release heading"
    assert (heading.group(1), heading.group(2)) == (VERSION, RELEASED), (
        "Bump app/core/version.py and the top CHANGELOG heading together")

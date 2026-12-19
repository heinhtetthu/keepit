"""Keepit's Terms of Service and Privacy Policy version.

The text lives in the web app (apps/web/src/pages/legal/). When it changes in a way
people should agree to again, give LEGAL_VERSION a new value there and here: the
new "Last updated" date, or date.N for a second change on the same day
(tests/test_legal.py keeps the two equal). Each new workspace stores the version its
owner accepted at sign-up, and when.
"""
# 2026-12-19: first published. 2026-12-19.2: self-service data export and workspace closure.
LEGAL_VERSION = "2026-12-19.2"

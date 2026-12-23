"""Test helper: stand in for ``requests.<verb>`` across the Supabase HTTP seam.

Supabase calls made by ``modules.auth_supabase`` / ``modules.account_store`` go through
``modules.supabase_http``; calls from modules not yet migrated still use bare ``requests.<verb>``.
Endpoint tests script one ordered response list for both, so patch both names with the SAME mock:
call order, call_args and side_effect consumption behave exactly as with a single ``requests.<verb>`` patch.
"""

from __future__ import annotations

from contextlib import contextmanager
from unittest.mock import patch


@contextmanager
def patch_http(verb: str, *args, **kwargs):
    with patch(f"requests.{verb}", *args, **kwargs) as mock:
        with patch(f"modules.supabase_http.{verb}", mock):
            yield mock

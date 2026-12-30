"""The visitor's address, for rate limits.

Behind Keepit's nginx (TRUST_PROXY_HEADERS=true) it is X-Real-IP, which nginx always sets
itself. X-Forwarded-For is never read here: visitors can send their own.
"""
from fastapi import Request

from app.core.config import get_settings


def client_ip(request: Request) -> str:
    if get_settings().TRUST_PROXY_HEADERS:
        ip = (request.headers.get("x-real-ip") or "").strip()
        if ip:
            return ip
    return request.client.host if request.client else "unknown"

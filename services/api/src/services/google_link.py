"""Which addresses an owner may set as the Google review link guests are sent to."""

import re
from urllib.parse import unquote, urlsplit

# Host -> its allowed paths. Other paths on Google's sites (/url?q=…) forward anywhere.
_PATHS = {
    "g.page": r"/.+",
    "maps.app.goo.gl": r"/.+",
    "search.google.com": r"/local/.+",
    "www.google.com": r"/maps(/.*)?",
    "google.com": r"/maps(/.*)?",
    "maps.google.com": r"/?|/maps(/.*)?",
}


def is_google_review_link(url: str) -> bool:
    # Browsers read "\" as "/" and resolve "..", so either could leave the allowed path.
    if re.search(r"[\s\\\x00-\x1f]", url):
        return False
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    allowed = _PATHS.get(parts.hostname or "")
    return (
        parts.scheme == "https"
        and "@" not in parts.netloc
        and port is None
        and allowed is not None
        and re.fullmatch(allowed, parts.path) is not None
        and ".." not in re.split(r"[/;]", unquote(parts.path))
    )

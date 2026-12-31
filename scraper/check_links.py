"""Check that the roasters' websites still work, and keep one GitHub issue with those to look at (issue #509).

    uv run --directory scraper python check_links.py [--dry-run]

links.yml runs this every week. It opens each `url` in roasters.yaml and
other-roasters.yaml; sort_link() says what is wrong with it and plan() what to do
with the issue. It only reports: a person decides whether a roaster has closed or
moved. `--dry-run` opens the links too, but only prints the issue text.
"""

import argparse
import http.client
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
from typing import NamedTuple
from urllib.parse import urlparse

import yaml
from bs4 import BeautifulSoup

from discovery import USER_AGENT
from normalize import HTML_PARSER, strip_diacritics
from roaster_health import BOT_LOGIN, ROOT, Action, apply, fetch_open_issues

TITLE = "Roaster links to check"
SECTIONS = {
    "dead": "Dead",
    "moved": "Moved to another domain",
    "down": "Down",
    "unknown": "Can't tell (not a fault: these sites refuse scripts)",
}
SOCIAL_DOMAINS = ("facebook.com", "instagram.com")
TIMEOUT_SECONDS = 30
RETRY_WAIT_SECONDS = 10
WORKERS = 8
MAX_PAGE_BYTES = 500_000
HOSTNAME_MISMATCH = 62  # OpenSSL's X509_V_ERR_HOSTNAME_MISMATCH

# Looked for only on a page with little text: a shop can sell things for "údržba".
SHORT_PAGE_LENGTH = 1500
PARKED = re.compile(
    r"registracia domen, hosting|na tejto domene zatial nic nie je|domena je (zaparkovana|na predaj)"
    r"|domain (is|may be) (parked|for sale)|buy this domain"
)
MAINTENANCE = re.compile(
    r"\bmaintenance\b|\budrzb|under construction|vo vystavbe|docasne (nedostupn|zatvoren|mimo prevadzky)"
)


class Answer(NamedTuple):
    """What came back for a link: a page, or an `error` ("dns", "wrong host", "certificate" or "connection")."""

    status: int | None = None
    url: str = ""  # where the redirects ended
    html: bytes | str = ""
    error: str = ""
    detail: str = ""


def domain(url):
    # shortcut: the last two labels, wrong for endings like .co.uk. Use a suffix list if a roaster gets one.
    return ".".join((urlparse(url).hostname or "").split(".")[-2:])


def sort_link(url, answer, http_answer=None):
    """What is wrong with a link: (a key of SECTIONS, the reason), or None if it works.

    `http_answer` is the answer of the http address, asked for when https has a certificate error.
    """
    if domain(url) in SOCIAL_DOMAINS:
        return "unknown", "Facebook or Instagram, not opened"
    if answer.error in ("wrong host", "certificate"):
        behind = sort_link(url, http_answer) if http_answer and not http_answer.error else None
        if behind and behind[0] in ("dead", "moved"):
            return behind
        return "dead" if answer.error == "wrong host" else "down", answer.detail
    if answer.error:
        return "dead" if answer.error == "dns" else "down", answer.detail

    text = BeautifulSoup(answer.html, HTML_PARSER).get_text(" ", strip=True)
    text = strip_diacritics(text).lower() if len(text) < SHORT_PAGE_LENGTH else ""
    if PARKED.search(text):
        return "dead", "parking page"
    if answer.status in (404, 410):
        return "dead", f"HTTP {answer.status}"
    if answer.status >= 500 or 300 <= answer.status < 400:  # 3xx: redirects without end
        return "down", f"HTTP {answer.status}"
    if answer.status >= 400:  # before "moved": a shop may send scripts to a bot check on another domain
        return "unknown", f"HTTP {answer.status}"
    if domain(answer.url) != domain(url):
        return "moved", f"now at `{answer.url.replace('`', '%60')}`"
    if MAINTENANCE.search(text):
        return "down", "maintenance page"
    return None


def read_error(exc):
    """The Answer for a request that got no page."""
    reason = getattr(exc, "reason", exc)
    if isinstance(reason, socket.gaierror):
        # EAI_AGAIN: the name server didn't answer, which says nothing about the domain.
        kind = "connection" if reason.errno == socket.EAI_AGAIN else "dns"
        return Answer(error=kind, detail="domain not found" if kind == "dns" else "name server didn't answer")
    if isinstance(reason, ssl.SSLCertVerificationError) and reason.verify_code == HOSTNAME_MISMATCH:
        return Answer(error="wrong host", detail="certificate for another host")
    if isinstance(reason, ssl.SSLError):
        why = getattr(reason, "verify_message", None) or reason.reason or "unknown"
        return Answer(error="certificate", detail=f"certificate error: {why}")
    return Answer(error="connection", detail=f"no answer: {type(reason).__name__}")


def fetch(url):
    # Some shops redirect forever without their cookie.
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        try:
            response = opener.open(request, timeout=TIMEOUT_SECONDS)
        except urllib.error.HTTPError as error:  # a page all the same
            response = error
        with response:
            return Answer(response.status, response.url, response.read(MAX_PAGE_BYTES))
    except (OSError, http.client.HTTPException, ValueError) as exc:  # ValueError: a redirect to a malformed address
        return read_error(exc)


def check(url):
    """Open a link, and once more after a pause if it is dead or down."""
    if domain(url) in SOCIAL_DOMAINS:
        return sort_link(url, Answer())
    for attempt in range(2):
        if attempt:
            time.sleep(RETRY_WAIT_SECONDS)
        answer = fetch(url)
        http_answer = None
        if answer.error in ("wrong host", "certificate"):
            http_answer = fetch(url.replace("https://", "http://", 1))
        found = sort_link(url, answer, http_answer)
        if not found or found[0] not in ("dead", "down"):
            break
    return found


def report(results):
    """The issue text for [(name, url, kind, reason)], or None when nothing is dead, moved or down."""
    if all(kind == "unknown" for _, _, kind, _ in results):
        return None
    parts = ["The weekly check of each `url` in `roasters.yaml` and `other-roasters.yaml` found these."]
    for kind, heading in SECTIONS.items():
        lines = [f"- {name}: <{url}> ({reason})" for name, url, found, reason in results if found == kind]
        if lines:
            parts.append(f"## {heading}\n\n" + "\n".join(lines))
    parts.append(
        "Open each link before changing a file: only a person can say whether a roaster has closed or moved. "
        "This text is updated after each check, and the issue is closed when nothing is dead, moved or down."
    )
    return "\n\n".join(parts)


def plan(body, issues):
    """The Actions that leave one open issue with this text, or none without a text."""
    existing = [i for i in issues if i["title"] == TITLE and i["author"]["login"] == BOT_LOGIN]
    if not body:
        comment = "Closing: the last check found no link that is dead, moved or down."
        return [Action("close", issue["number"], TITLE, comment) for issue in existing]
    if not existing:
        return [Action("create", None, TITLE, body)]
    return [Action("update", issue["number"], TITLE, body) for issue in existing[:1] if issue["body"] != body]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="print the issue text without touching the issue")
    args = parser.parse_args()

    links = [
        (roaster["name"], roaster["url"])
        for path in ("roasters.yaml", "other-roasters.yaml")
        for roaster in yaml.safe_load((ROOT / path).read_text())["roasters"]
        if roaster.get("url")  # a roastery without a website has none
    ]
    # Several at once, because each link is another site.
    with ThreadPoolExecutor(WORKERS) as pool:
        found = pool.map(check, [url for _, url in links])
        results = [(*link, *problem) for link, problem in zip(links, found, strict=True) if problem]
    body = report(results)
    print(body or "Nothing is dead, moved or down")
    if not args.dry_run and apply(plan(body, fetch_open_issues())):
        sys.exit(1)


if __name__ == "__main__":
    main()

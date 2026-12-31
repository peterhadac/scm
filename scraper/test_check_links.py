"""Tests for check_links.py: how an answer is sorted, and what happens to the issue. No network."""

import socket
import ssl
import urllib.error

import pytest

import check_links
from check_links import TITLE, Answer, plan, read_error, report, sort_link

URL = "https://www.x.sk/"
SHOP = "<title>Pražiareň</title><p>Čerstvo pražená káva</p>"
# What Websupport shows on a lapsed domain (Bowlèn and Koloniál, 2026-12-31).
PARKING = "<title>Registrácia domén, hosting a servery :: Websupport.sk</title><p>Na tejto doméne zatiaľ nič nie je</p>"
WRONG_HOST = Answer(error="wrong host", detail="certificate for another host")
EXPIRED = Answer(error="certificate", detail="certificate error: certificate has expired")


def page(status=200, url=URL, html=SHOP):
    return Answer(status, url, html)


@pytest.mark.parametrize(
    ("answer", "http_answer", "kind"),
    [
        (page(), None, None),
        (page(url="https://shop.x.sk/sk/"), None, None),  # another host of the same domain
        (Answer(error="dns"), None, "dead"),
        (page(404), None, "dead"),
        (page(410), None, "dead"),
        (page(html=PARKING), None, "dead"),
        (page(url="https://parking.example/", html=PARKING), None, "dead"),
        (WRONG_HOST, page(url="http://www.x.sk/"), "dead"),
        (WRONG_HOST, page(url="http://www.x.sk/", html=PARKING), "dead"),
        (WRONG_HOST, page(url="https://y.sk/"), "moved"),  # Habesh
        (WRONG_HOST, Answer(error="connection"), "dead"),
        (page(url="https://y.sk/"), None, "moved"),
        (page(403, url="https://y.sk/"), None, "unknown"),  # maybe a bot check
        (page(429, url="https://y.sk/"), None, "unknown"),
        (EXPIRED, EXPIRED, "down"),  # Jager Kaffee: http leads back to https
        (EXPIRED, page(html=PARKING), "dead"),
        (Answer(error="connection"), None, "down"),
        (page(503), None, "down"),
        (page(302), None, "down"),  # redirects without end
        (page(html="<h1>Prebieha údržba</h1>"), None, "down"),
        (page(html="<h1>Čistenie a údržba</h1>" + "<p>Kávovar</p>" * 300), None, None),  # a shop's category
        (page(403), None, "unknown"),
        (page(429), None, "unknown"),
    ],
)
def test_sort_link(answer, http_answer, kind):
    found = sort_link(URL, answer, http_answer)
    assert (found and found[0]) == kind


@pytest.mark.parametrize("url", ["https://www.facebook.com/x", "https://www.instagram.com/x/"])
def test_social_links_are_not_opened(url, monkeypatch):
    monkeypatch.setattr(check_links, "fetch", lambda url: pytest.fail("opened"))
    assert check_links.check(url)[0] == "unknown"


def certificate_error(code, message):
    error = ssl.SSLCertVerificationError(1, message)
    error.verify_code, error.verify_message = code, message
    return urllib.error.URLError(error)


@pytest.mark.parametrize(
    ("exc", "error"),
    [
        (urllib.error.URLError(socket.gaierror(socket.EAI_NONAME, "unknown name")), "dns"),
        (urllib.error.URLError(socket.gaierror(socket.EAI_AGAIN, "try again")), "connection"),
        (certificate_error(62, "Hostname mismatch"), "wrong host"),
        (certificate_error(10, "certificate has expired"), "certificate"),
        (TimeoutError(), "connection"),
        (urllib.error.URLError("no host given"), "connection"),
    ],
)
def test_read_error(exc, error):
    assert read_error(exc).error == error


@pytest.mark.parametrize(
    ("answers", "kind", "opened"),
    [
        ([page(503), page()], None, [URL, URL]),
        ([page(503), page(503)], "down", [URL, URL]),
        ([page(429)], "unknown", [URL]),
        ([WRONG_HOST, page(url="https://y.sk/")], "moved", [URL, "http://www.x.sk/"]),
    ],
)
def test_check_tries_a_failed_link_twice(answers, kind, opened, monkeypatch):
    calls = []
    monkeypatch.setattr(check_links, "fetch", lambda url: calls.append(url) or answers[len(calls) - 1])
    monkeypatch.setattr(check_links, "RETRY_WAIT_SECONDS", 0)
    found = check_links.check(URL)
    assert (found and found[0], calls) == (kind, opened)


DEAD = ("Mŕtva", "https://a.sk/", "dead", "HTTP 404")
REFUSED = ("Tichá", "https://b.sk/", "unknown", "HTTP 403")


def issue(body="old", title=TITLE, login="app/github-actions"):
    return {"number": 7, "title": title, "body": body, "author": {"login": login}}


def test_report_lists_the_refused_links_apart():
    body = report([REFUSED, DEAD])
    assert body.index("## Dead") < body.index("https://a.sk/") < body.index("## Can't tell") < body.index("https://b.sk/")
    assert "## Moved" not in body


def test_refused_links_alone_are_no_reason_for_an_issue():
    assert report([REFUSED]) is None
    assert report([]) is None


def test_keeps_one_issue():
    body = report([DEAD])
    assert [a.kind for a in plan(body, [])] == ["create"]
    assert [(a.kind, a.number, a.text) for a in plan(body, [issue()])] == [("update", 7, body)]
    assert plan(body, [issue(body)]) == []
    assert [(a.kind, a.number) for a in plan(None, [issue()])] == [("close", 7)]
    assert plan(None, []) == []


def test_leaves_issues_of_others_alone():
    others = [issue(login="someone"), issue(title="Roaster health: X")]
    assert plan(None, others) == []
    assert [a.kind for a in plan("text", others)] == ["create"]

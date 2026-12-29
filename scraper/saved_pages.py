"""Shop pages kept in a directory, so work on a rule doesn't hit the shops again."""

import hashlib
import json
from types import SimpleNamespace


def page_path(pages_dir, url):
    return pages_dir / (hashlib.sha1(url.encode()).hexdigest() + ".html")


class SavedListings:
    """A crawler that reads a category page from `pages_dir`, and fetches and saves it when it isn't there.

    Without a `crawler` it only reads, and notes in `missing` what it didn't find.
    """

    def __init__(self, pages_dir, crawler=None):
        self.pages_dir, self.crawler, self.missing = pages_dir, crawler, []

    async def arun(self, url, config=None):
        path = page_path(self.pages_dir, url).with_suffix(".listing.json")
        if path.exists():
            return SimpleNamespace(success=True, **json.loads(path.read_text()))
        if not self.crawler:
            self.missing.append(url)
            return SimpleNamespace(success=False, error_message="not saved")
        result = await self.crawler.arun(url, config=config)
        if result and result.success:
            path.write_text(json.dumps({k: getattr(result, k) for k in ("url", "redirected_url", "html", "links")}))
        return result

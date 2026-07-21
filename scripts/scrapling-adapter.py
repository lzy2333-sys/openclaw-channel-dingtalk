#!/usr/bin/env python3
import json
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urljoin


def emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))
    sys.stdout.flush()


def fail(operation, started, code, message):
    emit(
        {
            "provider": "scrapling",
            "operation": operation,
            "success": False,
            "statusCode": None,
            "finalUrl": None,
            "content": "",
            "contentLength": 0,
            "title": None,
            "latencyMs": int((time.time() - started) * 1000),
            "errorCode": code,
            "errorMessage": str(message)[:500],
            "fetchedAt": datetime.now(timezone.utc).isoformat(),
        }
    )


def collect_links(selector, final_url):
    links = []
    for anchor in selector.css("a")[:40]:
        href = (anchor.attrib.get("href") or "").strip()
        if not href:
            continue
        text = " ".join([item.strip() for item in anchor.css("*::text").getall() if item and item.strip()])[:160]
        links.append({"url": urljoin(final_url, href), "text": text})
    return links


def main():
    started = time.time()
    raw = sys.stdin.read().strip()
    try:
        req = json.loads(raw) if raw else {}
    except Exception as error:
        fail("health", started, "INVALID_JSON_INPUT", error)
        return

    operation = req.get("operation") or "fetch"
    url = req.get("url") or "https://example.com/"
    timeout_ms = int(req.get("timeoutMs") or 15000)
    timeout = max(1, int(timeout_ms / 1000))

    if operation == "health":
        try:
            import scrapling
            from scrapling import Selector  # noqa: F401

            emit(
                {
                    "provider": "scrapling",
                    "operation": "health",
                    "success": True,
                    "statusCode": None,
                    "finalUrl": None,
                    "content": "",
                    "contentLength": 0,
                    "title": "scrapling",
                    "latencyMs": int((time.time() - started) * 1000),
                    "errorCode": None,
                    "errorMessage": None,
                    "modulePath": getattr(scrapling, "__file__", None),
                    "version": getattr(scrapling, "__version__", None),
                    "fetchedAt": datetime.now(timezone.utc).isoformat(),
                }
            )
        except Exception as error:
            fail("health", started, "SCRAPLING_IMPORT_FAILED", error)
        return

    if operation not in ("fetch", "extract"):
        fail(operation, started, "UNSUPPORTED_OPERATION", operation)
        return

    try:
        import curl_cffi.requests as requests
        from scrapling import Selector

        response = requests.get(
            url,
            timeout=timeout,
            impersonate="chrome",
            headers={"accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"},
        )
        final_url = str(response.url)
        html = response.text or ""
        selector = Selector(html)
        title = selector.css("title::text").get() or None
        text_nodes = selector.css("body *::text").getall() or selector.css("body::text").getall() or []
        content = " ".join([item.strip() for item in text_nodes if item and item.strip()])[:16000]
        links = collect_links(selector, final_url)
        emit(
            {
                "provider": "scrapling",
                "operation": operation,
                "success": True,
                "statusCode": int(response.status_code),
                "finalUrl": final_url,
                "content": content,
                "contentLength": len(content),
                "title": title,
                "latencyMs": int((time.time() - started) * 1000),
                "errorCode": None,
                "errorMessage": None,
                "links": links,
                "fetchedAt": datetime.now(timezone.utc).isoformat(),
            }
        )
    except Exception as error:
        fail(operation, started, "SCRAPLING_FETCH_FAILED", error)


if __name__ == "__main__":
    main()

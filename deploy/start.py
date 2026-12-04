"""Start the private API, or probe its authenticated health endpoint from Docker."""

import argparse
import http.client
import os
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--healthcheck", action="store_true")
    args = parser.parse_args()
    try:
        port = int(os.environ.get("PORT", "8000"))
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        parser.error("PORT must be an integer from 1 to 65535")

    if args.healthcheck:
        token = os.environ.get("FAILUREFORGE_API_TOKEN", "")
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            connection.request("GET", "/api/health", headers={"Authorization": f"Bearer {token}"})
            return 0 if connection.getresponse().status == 200 else 1
        except (OSError, http.client.HTTPException):
            return 1
        finally:
            connection.close()

    data_dir = os.environ.get("FAILUREFORGE_DATA_DIR", "/var/lib/failureforge")
    # The CLI enforces bearer auth on non-loopback binds. Uvicorn receives SIGTERM directly.
    os.execv(sys.executable, [sys.executable, "-m", "failureforge", "--data-dir", data_dir,
                              "serve", "--host", "0.0.0.0", "--port", str(port)])


if __name__ == "__main__":
    raise SystemExit(main())

"""Transcribe a video or podcast link from inside an E2B sandbox with Importly."""

import os
import sys

from dotenv import load_dotenv
from e2b_code_interpreter import Sandbox

load_dotenv()

URL = sys.argv[1] if len(sys.argv) > 1 else "https://www.youtube.com/watch?v=UNP03fDSj1U"

# The code an agent would generate and run in the sandbox. The sandbox has its
# own cloud IP, which YouTube and similar sites often block, so it asks Importly
# for the transcript instead of trying to fetch the media itself. Standard
# library only, so it runs on any sandbox template.
CODE = r"""
import os, json, urllib.request, urllib.error

req = urllib.request.Request(
    "https://api.importly.io/transcribe",
    data=json.dumps({"url": os.environ["MEDIA_URL"], "wait": 60}).encode(),
    headers={
        "Authorization": "Bearer " + os.environ["IMPORTLY_API_KEY"],
        "Content-Type": "application/json",
    },
    method="POST",
)
try:
    with urllib.request.urlopen(req, timeout=90) as resp:
        body = json.load(resp)
except urllib.error.HTTPError as e:
    body = json.load(e)

if not body["success"]:
    print("error:", body["code"], body["error"])
else:
    data = body["data"]
    if data["status"] != "completed":
        # Long media can outlast the wait. Finish with GET /transcribe/status?id=<jobId>
        # or a webhook: https://www.importly.io/docs/endpoints/transcribe-status
        print("not finished yet:", data["status"], "- job", data["jobId"])
    else:
        result = data["result"]
        print(result["source"], result["language"], str(result["duration"]) + "s")
        for seg in result["data"]["segments"][:10]:
            print("[%7.2f] %s" % (seg["start"], seg["text"]))
"""


def main() -> None:
    sandbox = Sandbox.create()  # alive for 5 minutes by default
    try:
        execution = sandbox.run_code(
            CODE,
            envs={"IMPORTLY_API_KEY": os.environ["IMPORTLY_API_KEY"], "MEDIA_URL": URL},
        )
        print("".join(execution.logs.stdout), end="")
        if execution.error:
            sys.exit(execution.error.name + ": " + execution.error.value)
    finally:
        sandbox.kill()


if __name__ == "__main__":
    main()

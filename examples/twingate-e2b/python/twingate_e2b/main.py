import os
import time

from dotenv import load_dotenv
from e2b import Sandbox

from .template import TEMPLATE_NAME


def connect_to_twingate(sandbox: Sandbox, service_key: str) -> None:
    # The key is passed only to the setup command, on standard input.
    sandbox.commands.run(
        "printf '%s' \"$TWINGATE_SERVICE_KEY\" | sudo twingate setup --headless -",
        envs={"TWINGATE_SERVICE_KEY": service_key},
    )
    sandbox.commands.run("sudo twingate start")
    for _ in range(24):
        if sandbox.commands.run("twingate status").stdout.strip() == "online":
            return
        time.sleep(5)
    log = sandbox.commands.run("sudo journalctl -u twingate -n 50 --no-pager || true").stdout
    raise RuntimeError("Twingate didn't come online:\n" + log)


def main() -> None:
    load_dotenv()
    sandbox = Sandbox.create(template=TEMPLATE_NAME)
    try:
        version = sandbox.commands.run("dpkg-query -W -f='${Version}' twingate").stdout
        print(f"Twingate Client {version} is installed in sandbox {sandbox.sandbox_id}.")

        service_key = os.environ.get("TWINGATE_SERVICE_KEY")
        if not service_key:
            print("TWINGATE_SERVICE_KEY isn't set, so the sandbox won't connect to Twingate.")
            return

        connect_to_twingate(sandbox, service_key)
        print("Twingate is online. The sandbox can reach these Resources:")
        print(sandbox.commands.run("twingate resources").stdout)

        url = os.environ.get("TWINGATE_RESOURCE_URL")
        if url:
            result = sandbox.commands.run(
                "curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \"$URL\"", envs={"URL": url}
            )
            print(f"{url} returned HTTP {result.stdout}.")
    finally:
        sandbox.kill()


if __name__ == "__main__":
    main()

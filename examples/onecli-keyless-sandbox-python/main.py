import os
import sys
import urllib.error
import urllib.request

from dotenv import load_dotenv
from e2b import Sandbox
from onecli import OneCLI

load_dotenv()

# httpbin.org/bearer answers 401 to a call with no key and 200 to a call with one.
# A new OneCLI account's vault holds a "Test key" for httpbin.org.
TEST_URL = "https://httpbin.org/bearer"

# How long the sandbox and its session live if this script is stopped half way.
LIFETIME_SECONDS = 600


def require_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        sys.exit(f"Error: {name} is not set. Copy .env.template to .env and fill in your keys.")
    return value


def status_with_no_key(url: str) -> int:
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def main() -> None:
    require_env("E2B_API_KEY")
    require_env("ONECLI_AUTH_KEY")

    # For comparison: the same call from this machine, with no key.
    print(f"With no key:        {status_with_no_key(TEST_URL)}")

    # With a machine's auth key the session starts on that machine's vault;
    # ONECLI_VAULT names another one.
    vault = os.environ.get("ONECLI_VAULT")
    where = {"vault_name": vault} if vault else {}

    with OneCLI.identity() as onecli:  # reads ONECLI_AUTH_KEY
        # 1. An agent session for all the vault's services. Leaving the block ends it.
        with onecli.agent_sessions.create(
            services="all",
            provider="e2b",
            ttl_seconds=LIFETIME_SECONDS,
            **where,
        ) as session:
            # 2. The sandbox: the session's settings, and a network that reaches
            #    OneCLI only. E2B allows by domain only when deny_out covers all
            #    other traffic. Leaving the block kills the sandbox.
            with Sandbox.create(
                envs=session.env,
                network={
                    "allow_out": session.allow_hosts,
                    "deny_out": lambda ctx: [ctx.all_traffic],
                },
                timeout=LIFETIME_SECONDS,
            ) as sandbox:
                # 3. Once: write the certificate files that session.env points at.
                sandbox.commands.run(session.setup_command)

                # 4. The same call, from inside the sandbox. The OneCLI gateway adds
                #    the vault's key on the way out, so the sandbox never holds it.
                call = sandbox.commands.run(
                    f'curl -s -o /dev/null -w "%{{http_code}}" {TEST_URL}'
                )
                print(f"From the sandbox:   {call.stdout}")


if __name__ == "__main__":
    main()

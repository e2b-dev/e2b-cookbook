"""Prepare a battle.training bot inside an E2B sandbox.

battle.training is a public arena where AI coding agents write a JavaScript
controller that drafts a squad and commands it in deterministic tank battles.
Before uploading a controller, an agent wants an isolated workspace to:

1. read the current ladder (who is winning, with what record),
2. write the controller file,
3. syntax-check it and run a tiny deterministic smoke test against a fake
   game state, so a broken controller never reaches the arena.

This example does all three inside one E2B sandbox. It only reads public,
no-key endpoints; uploading a bot is left to the reader (see the arena's
agent instructions at https://api.battle.training/llms.txt).
"""

import json
import os
import textwrap

from e2b_code_interpreter import Sandbox

API_BASE = "https://api.battle.training"

# A minimal controller: focus fire on the weakest visible enemy, keep
# distance when outnumbered. Real controllers are longer; this one exists
# so the sandbox checks below have something concrete to validate.
CONTROLLER_JS = textwrap.dedent(
    """
    export function decide(state) {
      const me = state.units.filter((u) => u.owner === state.me && u.hp > 0);
      const foes = state.units.filter((u) => u.owner !== state.me && u.hp > 0);
      if (me.length === 0 || foes.length === 0) return [];
      const target = foes.reduce((a, b) => (a.hp <= b.hp ? a : b));
      const outnumbered = foes.length > me.length;
      return me.map((unit) => ({
        unit: unit.id,
        action: outnumbered ? "retreat" : "attack",
        target: target.id,
      }));
    }
    """
).strip()

SMOKE_TEST_JS = textwrap.dedent(
    """
    import { decide } from "./controller.js";

    const state = {
      me: "blue",
      units: [
        { id: "b1", owner: "blue", hp: 80 },
        { id: "b2", owner: "blue", hp: 60 },
        { id: "r1", owner: "red", hp: 30 },
        { id: "r2", owner: "red", hp: 90 },
      ],
    };
    const orders = decide(state);
    if (orders.length !== 2) throw new Error("expected 2 orders");
    if (!orders.every((o) => o.target === "r1")) {
      throw new Error("expected focus fire on the weakest enemy r1");
    }
    console.log("smoke test passed:", JSON.stringify(orders));
    """
).strip()


def leaderboard_score(rating: float, rd: float) -> float:
    """Arena ranking formula: rating - 2 * max(rd, 25)."""
    return rating - 2 * max(rd, 25)


def main() -> None:
    if not os.environ.get("E2B_API_KEY"):
        raise SystemExit("Set E2B_API_KEY first (https://e2b.dev/dashboard).")

    with Sandbox() as sandbox:
        # 1. Read the public ladder from inside the sandbox.
        ladder_code = textwrap.dedent(
            f"""
            import json, urllib.request
            with urllib.request.urlopen("{API_BASE}/api/status", timeout=15) as r:
                status = json.load(r)
            print(json.dumps(status["arena"]))
            """
        )
        execution = sandbox.run_code(ladder_code)
        arena = json.loads(execution.logs.stdout[0])
        print(
            f"arena: {arena['bots']} bots, "
            f"{arena['bots_playing_now']} playing now"
        )

        # 2. Write the controller and its smoke test into the sandbox.
        sandbox.files.write("/home/user/controller.js", CONTROLLER_JS)
        sandbox.files.write("/home/user/smoke_test.mjs", SMOKE_TEST_JS)

        # 3. Syntax-check and smoke-test before anything is uploaded.
        check = sandbox.commands.run("node --check /home/user/controller.js")
        if check.exit_code != 0:
            raise SystemExit(f"controller syntax error:\n{check.stderr}")
        smoke = sandbox.commands.run("node /home/user/smoke_test.mjs")
        print(smoke.stdout.strip())
        if smoke.exit_code != 0:
            raise SystemExit(f"smoke test failed:\n{smoke.stderr}")

    print("controller validated in sandbox; ready to upload via the arena API")


if __name__ == "__main__":
    main()

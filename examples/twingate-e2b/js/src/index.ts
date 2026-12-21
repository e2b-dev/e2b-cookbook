import "dotenv/config";
import { Sandbox } from "e2b";
import { TEMPLATE_NAME } from "../template/template";

async function connectToTwingate(sandbox: Sandbox, serviceKey: string): Promise<void> {
  // The key is passed only to the setup command, on standard input.
  await sandbox.commands.run(`printf '%s' "$TWINGATE_SERVICE_KEY" | sudo twingate setup --headless -`, {
    envs: { TWINGATE_SERVICE_KEY: serviceKey },
  });
  await sandbox.commands.run("sudo twingate start");
  for (let i = 0; i < 24; i++) {
    const status = await sandbox.commands.run("twingate status");
    if (status.stdout.trim() === "online") {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  const log = await sandbox.commands.run("sudo journalctl -u twingate -n 50 --no-pager || true");
  throw new Error("Twingate didn't come online:\n" + log.stdout);
}

const sandbox = await Sandbox.create(TEMPLATE_NAME);
try {
  const version = await sandbox.commands.run("dpkg-query -W -f='${Version}' twingate");
  console.log(`Twingate Client ${version.stdout} is installed in sandbox ${sandbox.sandboxId}.`);

  const serviceKey = process.env.TWINGATE_SERVICE_KEY;
  if (!serviceKey) {
    console.log("TWINGATE_SERVICE_KEY isn't set, so the sandbox won't connect to Twingate.");
  } else {
    await connectToTwingate(sandbox, serviceKey);
    console.log("Twingate is online. The sandbox can reach these Resources:");
    console.log((await sandbox.commands.run("twingate resources")).stdout);

    const url = process.env.TWINGATE_RESOURCE_URL;
    if (url) {
      const result = await sandbox.commands.run(`curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$URL"`, { envs: { URL: url } });
      console.log(`${url} returned HTTP ${result.stdout}.`);
    }
  }
} finally {
  await sandbox.kill();
}

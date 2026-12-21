# Twingate with E2B sandboxes

[Twingate](https://www.twingate.com) gives an E2B sandbox access to specific private resources, such as a staging API or an internal package registry, without opening them to the internet. Each sandbox connects as a Twingate [Service](https://www.twingate.com/docs/services) and can reach only the Resources you assign to that Service. The sandbox's other traffic goes to the internet as before.

This example, in [Python](./python) and [TypeScript](./js), builds a sandbox template with the Twingate Client installed. Each sandbox created from the template sets up the Client in headless mode with your Service Key, starts it, and lists the Resources it can reach. Setup runs in each sandbox rather than in the template, so the template has no Service Key, and each sandbox gets its own device ID.

For the full setup, including network settings and troubleshooting, see [Access Private Resources from E2B Sandboxes](https://www.twingate.com/docs/e2b-with-twingate) in the Twingate docs.

## Setup

1. In the Twingate Admin Console, [create a Service](https://www.twingate.com/docs/services#create-a-new-service) and assign it only the Resources the sandbox needs. Then generate a Service Key with a short expiration ([Service Key lifecycle](https://www.twingate.com/docs/services#service-key-lifecycle)).
2. Copy `.env.template` to `.env`, and set:
   - `E2B_API_KEY`
   - `TWINGATE_SERVICE_KEY`: the contents of the Service Key file. The key spans several lines, so wrap it in single quotes.
   - `TWINGATE_RESOURCE_URL` (optional): the URL of a web Resource to check with `curl`

   If you leave `TWINGATE_SERVICE_KEY` unset, the example will only check that the Client is installed.

   A key in `.env` is saved on disk, so you should only put a test key there. For a real key, inject `TWINGATE_SERVICE_KEY` from your secret manager instead, for example with 1Password's [`op run`](https://developer.1password.com/docs/cli/reference/commands/run/).
3. Build the `twingate` template once, from either language:

   ```bash
   cd js && npm install && npm run e2b:build
   # or
   cd python && poetry install && poetry run build-template
   ```

Don't run `twingate setup` in the template build. If you do, your Service Key will be saved in the template, and sandboxes will keep starting with that key after you rotate or delete it.

## Run

```bash
cd js && npm start
# or
cd python && poetry run start
```

The example creates a sandbox from the template and prints the Client version. With `TWINGATE_SERVICE_KEY` set, it then connects the sandbox to Twingate and prints the Service's Resources, plus the HTTP status code from `TWINGATE_RESOURCE_URL` if you set one. Last, it kills the sandbox.

## Updating the Client

Sandboxes created from the template run the version of the Client that the template was built with. To update the Client, rebuild the template with `skipCache: true` in `js/template/build.ts` or `skip_cache=True` in `python/twingate_e2b/build_template.py`. Otherwise, E2B will reuse the cached install step.

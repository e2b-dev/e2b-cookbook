from e2b import Template

TEMPLATE_NAME = "twingate"

# E2B's base image with the Twingate Client installed. There's no Service Key
# in the template: each sandbox runs headless setup with its key after it starts.
# The install writes a device ID, which the build removes so that each sandbox
# gets its own during setup.
twingate_template = (
    Template()
    .from_base_image()
    .run_cmd(
        "curl -fsSL -o /tmp/twingate-install.sh https://binaries.twingate.com/client/linux/install.sh"
        " && sudo bash /tmp/twingate-install.sh"
        " && sudo rm -f /etc/twingate/device_id"
    )
)

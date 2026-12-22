from dotenv import load_dotenv
from e2b import Template, default_build_logger

from .template import TEMPLATE_NAME, twingate_template


def main() -> None:
    load_dotenv()
    # To update the Client, add skip_cache=True. Otherwise, E2B reuses the cached install step.
    build_info = Template.build(twingate_template, TEMPLATE_NAME, on_build_logs=default_build_logger())
    print(f"built template {TEMPLATE_NAME}: {build_info}")


if __name__ == "__main__":
    main()

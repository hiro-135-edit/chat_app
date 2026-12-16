#!/usr/bin/env python3
"""Inspect production SES readiness without reading secrets or sending email."""
import argparse
import json
from control import AWS, load_config, mail_readiness


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-disabled", action="store_true", help="Inspect prepared SES resources before enabling delivery")
    args = parser.parse_args()
    aws = AWS()
    config = load_config(aws)
    if args.check_disabled:
        config["mail"] = {**config.get("mail", {}), "enabled": True,
                          "domain": "chatroomblog.com", "configuration_set": "chatapp-transactional"}
    try:
        status = mail_readiness(aws, config)
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
    print(json.dumps(status, indent=2))
    if status["enabled"] and not status["ready"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

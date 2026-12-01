#!/usr/bin/env python3
"""Create reviewed SecureString parameters; never copy secrets from old task definitions."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit
from control import AWS, load_config

NAMES = {"DATABASE_URL", "SECRET_KEY_BASE", "BFF_SHARED_TOKEN", "DEVISE_JWT_SECRET_KEY"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--input-file", type=Path)
    args = parser.parse_args()
    if not args.execute:
        print("Would create four /chatapp/secrets/* SecureString parameters from a reviewed private JSON file; no overwrite.")
        return
    if not args.input_file or not args.input_file.is_file():
        raise SystemExit("A reviewed --input-file is required")
    if args.input_file.is_symlink() or args.input_file.stat().st_mode & 0o077:
        raise SystemExit("Secret input must be a regular private file (chmod 600)")
    try:
        values = json.loads(args.input_file.read_text())
    except (ValueError, OSError):
        raise SystemExit("Cannot read the private JSON input") from None
    if not isinstance(values, dict) or set(values) != NAMES or not all(isinstance(v, str) and v for v in values.values()):
        raise SystemExit("Exactly four nonempty secret values are required")
    if any(len(values[k]) < 32 for k in NAMES - {"DATABASE_URL"}):
        raise SystemExit("Signing and shared secrets must contain at least 32 characters")
    aws = AWS(execute=True)
    config = load_config(aws)
    try:
        url = urlsplit(values["DATABASE_URL"])
        valid = url.scheme in {"postgres", "postgresql"} and url.hostname == config["db_address"] and bool(url.password)
    except ValueError:
        valid = False
    if not valid:
        raise SystemExit("DATABASE_URL must point to the verified restored DB")
    for name in sorted(NAMES):
        try:
            aws.call("ssm", "get-parameter", {"Name": "/chatapp/secrets/" + name, "WithDecryption": False})
        except RuntimeError as exc:
            if "ParameterNotFound" not in str(exc):
                raise
        else:
            raise SystemExit("A destination parameter exists; review partial migration before retry")
    for name in sorted(NAMES):
        aws.call("ssm", "put-parameter", {"Name": "/chatapp/secrets/" + name, "Type": "SecureString",
                 "Tier": "Standard", "Value": values[name], "Overwrite": False})
        print("Created parameter: " + name)


if __name__ == "__main__":
    main()

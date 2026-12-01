#!/usr/bin/env python3
"""Read a Terraform JSON plan on stdin; never executes it."""
import argparse
import json
import sys
from control import guard_plan

p = argparse.ArgumentParser()
p.add_argument("scope", choices=["persistent", "bootstrap", "runtime"])
args = p.parse_args()
guard_plan(json.load(sys.stdin), args.scope)
print("Plan guard passed")

#!/usr/bin/env python3
"""Read-only adoption checks. Run immediately before an approved persistent apply."""
from control import AWS, ACCOUNT

aws = AWS()
assert aws.call("sts", "get-caller-identity")["Account"] == ACCOUNT
blocked = []
stacks = aws.call("cloudformation", "describe-stacks")["Stacks"]
for stack in stacks:
    if stack["StackStatus"] == "DELETE_COMPLETE":
        continue
    resources = aws.call("cloudformation", "list-stack-resources", {"StackName": stack["StackName"]})["StackResourceSummaries"]
    for r in resources:
        physical = r.get("PhysicalResourceId", "")
        if physical == "chatapp-ecs" or physical.endswith("/chatapp-ecs/nginx-task-service-vsvl6nbk"):
            blocked.append(stack["StackName"])
if blocked:
    raise SystemExit("CloudFormation ownership must be released with Retain before apply: " + ", ".join(blocked))
print("Account and CloudFormation ownership checks passed")

#!/usr/bin/env python3
"""USD model using the official Tokyo list-price snapshot checked on 2026-12-01."""
import argparse
import calendar
import math
from datetime import date


def estimate(year=2026, month=12, warmup_hours=1, stop_minutes=10,
             lcu=0.1, ecr_gb=5.68, backup_gb=20):
    days = calendar.monthrange(year, month)[1]
    business_days = sum(date(year, month, d).weekday() != 6 for d in range(1, days + 1))
    always = days * 24
    timed = business_days * (12 + warmup_hours + stop_minutes / 60)
    # ALB/NAT partial hours are rounded up; conservative IPv4 allowance too.
    rounded = business_days * math.ceil(12 + warmup_hours + stop_minutes / 60)
    costs = {
        "ECS Fargate (0.5 vCPU / 1 GB)": ((0.5 * .05056 + .00553) * always, (0.5 * .05056 + .00553) * timed),
        "RDS db.t4g.micro Single-AZ": (.025 * always, .025 * timed),
        "RDS gp3 20 GB": (20 * .138, 20 * .138),
        "RDS billed backup 20 GB assumption": (backup_gb * .095, backup_gb * .095),
        "ALB hours": (.0243 * always, .0243 * rounded),
        "ALB LCU (0.1 average assumption)": (.008 * lcu * always, .008 * lcu * rounded),
        "ALB public IPv4 x 2": (.005 * 2 * always, .005 * 2 * rounded),
        "Public NAT Gateway x 1": (.062 * always, .062 * rounded),
        "NAT Elastic IP x 1": (.005 * always, .005 * rounded),
        "NAT processed data 10 GB assumption": (.062 * 10, .062 * 10),
        "ECR stored 5.68 GB conservative allowance": (.10 * ecr_gb, .10 * ecr_gb),
        "CloudWatch ingest 1 GB + 7-day storage": (.76 + .033 * 7 / days, .76 + .033 * 7 / days),
        "Route53 zone + 25k ordinary queries": (.50 + .40 * .025, .50 + .40 * .025),
        "S3 state/versions/requests allowance": (.05, .05),
        "Interface endpoint / S3 Gateway endpoint / IAM / public ACM / standard SSM": (0, 0),
    }
    return business_days, always, timed, rounded, costs


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--year", type=int, default=2026)
    p.add_argument("--month", type=int, default=12)
    args = p.parse_args()
    biz, full, timed, rounded, costs = estimate(args.year, args.month)
    print(f"{args.year}-{args.month:02}: {biz} business days, always={full}h, scheduled={timed:.2f}h, hourly-rounded={rounded}h")
    print("| Service | 24/7 USD | Scheduled USD |")
    print("|---|---:|---:|")
    for label, (a, b) in costs.items(): print(f"| {label} | {a:.2f} | {b:.2f} |")
    a, b = (sum(v[i] for v in costs.values()) for i in (0, 1))
    print(f"| TOTAL | {a:.2f} | {b:.2f} |")
    print(f"Savings: {a-b:.2f} USD ({100*(1-b/a):.1f}%). Tax, FX, data egress, CPU credits and initial restore are excluded.")

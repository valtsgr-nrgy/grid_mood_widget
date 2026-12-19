#!/usr/bin/env python3
"""Turn your meter's interval data into the 24-value USAGE array for widget/widget.js.

Works with most retailer / distributor CSV exports (OVO, Powercor/CitiPower "myEnergy", etc.)
that have one row per interval with a timestamp and a kWh reading.

    python3 tools/usage_profile.py my_usage.csv
    python3 tools/usage_profile.py my_usage.csv --time-col "Read Start" --kwh-col "Consumption (kWh)"

It averages your use for each hour of the day, scales the busiest hour to 1.0, and prints a line
to paste over `const USAGE = [...]` in widget/widget.js. Nothing leaves your machine.
Keep the CSV out of git: it can hold your NMI and account number (.gitignore skips *.csv).
"""
import argparse, csv, sys
from collections import defaultdict
from datetime import datetime

FORMATS = ["%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M",
           "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%y %H:%M"]


def parse_time(s):
    s = s.strip().replace("Z", "")[:19]
    for f in FORMATS:
        try:
            return datetime.strptime(s, f)
        except ValueError:
            pass
    return None


def parse_num(s):
    try:
        return float(s.strip())
    except (ValueError, AttributeError):
        return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv")
    ap.add_argument("--time-col", help="column with the interval start time (default: first column that parses as a date)")
    ap.add_argument("--kwh-col", help="column with kWh used (default: first numeric column after the time column)")
    a = ap.parse_args()

    with open(a.csv, newline="", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    if not rows:
        sys.exit("No rows found.")
    cols = list(rows[0].keys())
    tcol = a.time_col or next((c for c in cols if parse_time(rows[0][c] or "")), None)
    if not tcol:
        sys.exit("Couldn't find a time column; pass --time-col. Columns: " + ", ".join(cols))
    after = cols[cols.index(tcol) + 1:]
    kcol = a.kwh_col or next((c for c in after if parse_num(rows[0][c]) is not None), None)
    if not kcol:
        sys.exit("Couldn't find a kWh column; pass --kwh-col. Columns: " + ", ".join(cols))

    per_slot = defaultdict(float)  # (date, hour) -> kWh, so half-hours add up to the hour
    for r in rows:
        t, k = parse_time(r.get(tcol) or ""), parse_num(r.get(kcol))
        if t and k is not None:
            per_slot[(t.date(), t.hour)] += k
    by_hour = defaultdict(list)
    for (_, h), k in per_slot.items():
        by_hour[h].append(k)
    if len(by_hour) < 24:
        sys.exit(f"Only found data for {len(by_hour)} of 24 hours; check the columns ({tcol!r}, {kcol!r}).")
    avg = [sum(by_hour[h]) / len(by_hour[h]) for h in range(24)]
    top = max(avg) or 1
    days = len({d for d, _ in per_slot})
    print(f"# {days} days from {tcol!r} / {kcol!r}; busiest hour {avg.index(max(avg))}:00, {max(avg):.2f} kWh on average")
    print("const USAGE = [" + ", ".join(f"{v / top:.2f}" for v in avg) + "];")


if __name__ == "__main__":
    main()

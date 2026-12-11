"""Run from backend/load on the Docker host after compose up. Only reads service stats."""

import json
import re
import subprocess
import sys
import time
from pathlib import Path

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
compose = ["docker", "compose"]
ids = subprocess.check_output([*compose, "ps", "-q"], text=True).split()
assert len(ids) == 4


def mib(value):
    num, unit = re.fullmatch(r"([0-9.]+)([a-zA-Z]+)", value).groups()
    return float(num) * {"GiB": 1024, "MiB": 1, "KiB": 1 / 1024, "B": 1 / 1048576}[unit]


for kind in ["read", "analysis"]:
    for count in (10, 50, 100):
        proc = subprocess.Popen(
            [*compose, "run", "--rm", "-T", "--no-deps", "driver", kind, str(count)],
            stdout=subprocess.PIPE,
            text=True,
        )
        samples = []
        while proc.poll() is None:
            stats = subprocess.check_output(
                ["docker", "stats", "--no-stream", "--format", "{{.CPUPerc}} {{.MemUsage}}", *ids],
                text=True,
            )
            data = [line.split() for line in stats.splitlines()]
            samples.append(
                [
                    time.time(),
                    sum(float(item[0][:-1]) for item in data),
                    sum(mib(item[1]) for item in data),
                ]
            )
        assert proc.returncode == 0
        result = json.loads(proc.stdout.read().strip().splitlines()[-1])
        selected = [row for row in samples if result["start"] <= row[0] <= result["end"]]
        assert selected, (samples, result)
        result["samples"] = len(selected)
        result["cpu_mean"] = round(sum(s[1] for s in selected) / len(selected), 1)
        result["cpu_peak"] = round(max(s[1] for s in selected), 1)
        result["memory_peak_mib"] = round(max(s[2] for s in selected), 1)
        print(json.dumps(result), flush=True)
        (out / f"{kind}-{count}.json").write_text(
            json.dumps(result | {"resources": selected}, indent=2) + "\n"
        )

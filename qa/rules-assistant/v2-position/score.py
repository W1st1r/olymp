"""Score every predeclared position calibration against the frozen labels."""
import argparse
import json
import statistics
from pathlib import Path


def prior(rows, head):
    return [statistics.mean(row["heads"][head][i] for row in rows) for i in range(4)]


def choose(scores, bias, alpha):
    return max(range(4), key=lambda i: scores[i] - alpha * bias[i]) + 1


def outcome(rows, choices, baseline):
    correct = [row["id"] for row in rows if choices[row["id"]] == row["expected"]]
    baseline = set(correct if baseline is None else baseline)
    return {"correct":len(correct), "total":len(rows), "first":sum(v == 1 for v in choices.values()),
            "right":correct, "choices":choices, "improvements":sorted(set(correct) - baseline),
            "regressions":sorted(baseline - set(correct))}


def evaluate(data):
    rows = data["cases"]
    if len(data["neutral"]) != 3 or len(rows) != 18:
        raise ValueError("The complete replay requires three neutral queries and eighteen cases.")
    neutral = [prior(data["neutral"], h) for h in range(2)]
    modes = {}
    base = None
    for h, name in enumerate(("original", "prefix")):
        for alpha in (0, .5, 1):
            choices = {r["id"]: choose(r["heads"][h], neutral[h], alpha) for r in rows}
            item = outcome(rows, choices, base)
            modes[f"{name}-{alpha}"] = item
            if base is None:
                base = item["right"]
    for h, name in enumerate(("original", "prefix")):
        for alpha in (.5, 1):
            choices = {}
            for parity in (0, 1):
                same_fold = [r for r in rows if int(r["id"][1:]) % 2 == parity]
                other_fold = [r for r in rows if int(r["id"][1:]) % 2 != parity]
                correction = prior(other_fold, h)
                choices.update({r["id"]:choose(r["heads"][h], correction, alpha) for r in same_fold})
            choices = {r["id"]: choices[r["id"]] for r in rows}
            modes[f"{name}-fold-{alpha}"] = outcome(rows, choices, base)
    return {"count":len(rows),"neutralMeans":neutral,"modes":modes,
            "timing":{"bothHeadsMedianS":statistics.median(r["seconds"] for r in rows),
                      "prefillMedianS":statistics.median(r["prefillMs"]/1000 for r in rows),
                      "fixedPrefixTokens":len(rows[0]["forced"]),
                      "neutralColdS":sum(r["seconds"] for r in data["neutral"])}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    summary = evaluate(json.loads((directory / "captures.json").read_text()))
    (directory / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False)+"\n")
    for name, result in summary["modes"].items():
        print(name, f"{result['correct']}/{result['total']}",
              f"first {result['first']}", "regressions", result["regressions"])

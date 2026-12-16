"""Expand the AI-authored English, Korean and Spanish templates into synthetic_{en,ko,es}.jsonl.

Every template is rendered into several variants with different slot values. The
split field is assigned per template (group split) so that variants of one template
never appear in more than one of train / val / test.
"""

import json
import random
import re
from pathlib import Path

import templates_en
import templates_es
import templates_ko

GENERATOR = "anthropic/claude-opus-5-5 (Claude Opus 5.5), template text authored by the model; slots filled by build.py"
VARIANTS = 4
SPLIT_FRACTIONS = (("train", 0.7), ("val", 0.1), ("test", 0.2))
TACTICS = {
    "U": "urgency",
    "A": "authority_impersonation",
    "P": "payment_request",
    "S": "secrecy_isolation",
    "L": "link_or_app_install",
    "C": "credential_request",
    "Z": "prize_or_too_good",
    "E": "emotional_hook",
}
OUT_DIR = Path(__file__).resolve().parent.parent
SLOT_RE = re.compile(r"\{(\w+)\}")


def render(template: str, slots: dict, rng: random.Random) -> str:
    chosen: dict[str, list[str]] = {}

    def fill(m: re.Match) -> str:
        key = m.group(1)
        pool = slots[key]
        used = chosen.setdefault(key, [])
        options = [v for v in pool if v not in used] or pool
        value = rng.choice(options)
        used.append(value)
        return value

    return SLOT_RE.sub(fill, template)


def perturb(text: str, lang: str, rng: random.Random) -> str:
    """Light surface variation: header prefixes, line breaks, trailing punctuation."""
    r = rng.random()
    if lang == "ko":
        if text.startswith("[Web발신]") and r < 0.3:
            text = text.replace("[Web발신]\n", "", 1).replace("[Web발신] ", "", 1)
        elif not text.startswith("[") and r > 0.85:
            text = "[Web발신]\n" + text
    if rng.random() < 0.15:
        text = text.replace(". ", ".\n", 1)
    if rng.random() < 0.1 and text[-1] in ".!":
        text = text[:-1]
    return text


def group_split(n: int, rng: random.Random) -> list[str]:
    ids = list(range(n))
    rng.shuffle(ids)
    out = [""] * n
    start = 0
    for i, (name, frac) in enumerate(SPLIT_FRACTIONS):
        end = n if i == len(SPLIT_FRACTIONS) - 1 else start + round(frac * n)
        for j in ids[start:end]:
            out[j] = name
        start = end
    return out


def build(lang: str, module) -> list[dict]:
    rng = random.Random(f"second-look-{lang}")
    rows = []
    entries = [("scam", t, codes) for codes, t in module.SCAM] + [("legit", t, "") for t in module.LEGIT]
    scam_splits = group_split(len(module.SCAM), rng)
    legit_splits = group_split(len(module.LEGIT), rng)
    splits = scam_splits + legit_splits
    for idx, (label, template, codes) in enumerate(entries):
        seen = set()
        attempts = 0
        while len(seen) < VARIANTS and attempts < 40:
            attempts += 1
            text = perturb(render(template, module.SLOTS, rng), lang, rng)
            if text in seen:
                continue
            seen.add(text)
            tid = f"{lang}-{label}-{idx:03d}"
            rows.append({
                "id": f"{tid}-v{len(seen)}",
                "template_id": tid,
                "lang": lang,
                "text": text,
                "label": label,
                "tactics": [TACTICS[c] for c in codes],
                "split": splits[idx],
                "generator": GENERATOR,
            })
    return rows


def main() -> None:
    for lang, module in (("en", templates_en), ("ko", templates_ko), ("es", templates_es)):
        rows = build(lang, module)
        path = OUT_DIR / f"synthetic_{lang}.jsonl"
        with path.open("w", encoding="utf-8") as f:
            for row in rows:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        by = {}
        for r in rows:
            by[(r["label"], r["split"])] = by.get((r["label"], r["split"]), 0) + 1
        print(lang, len(rows), dict(sorted(by.items())))


if __name__ == "__main__":
    main()

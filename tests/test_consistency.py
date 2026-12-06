"""Things that must stay the same between the Python pipeline and the app. Each one, if it drifts,
breaks the app quietly instead of failing loudly."""

import argparse
import contextlib
import io
import json
import os
import re
import tempfile
import unittest
from pathlib import Path

import build_dataset_v2
import fetch_wiki

APP = "mobile/src"


def ts_string_constant(path: str, name: str) -> str:
    """The value of `export const NAME = 'a' + 'b';` in a TypeScript file."""
    source = Path(path).read_text(encoding="utf-8")
    match = re.search(rf"export const {name} =\s*((?:'(?:[^'\\]|\\.)*'\s*\+?\s*)+);", source)
    if not match:
        raise AssertionError(f"{name} not found in {path}")
    return "".join(re.findall(r"'((?:[^'\\]|\\.)*)'", match.group(1)))


class ConsistencyTest(unittest.TestCase):
    def test_app_uses_the_prompt_the_model_was_trained_with(self):
        app_prompt = ts_string_constant(f"{APP}/services/triviaParsing.ts", "STUDENT_SYSTEM_PROMPT")
        self.assertEqual(app_prompt, build_dataset_v2.STUDENT_SYSTEM_PROMPT)

    def test_app_topics_match_the_fact_rules(self):
        source = Path(f"{APP}/types/trivia.ts").read_text(encoding="utf-8")
        block = re.search(r"export const CATEGORIES = \[(.*?)\]", source, re.S).group(1)
        app_topics = re.findall(r"'([^']+)'", block)
        self.assertEqual(sorted(app_topics), sorted(fetch_wiki.CATEGORY_RULES))

    def test_app_topic_rules_are_up_to_date(self):
        """After changing fetch_wiki.py: `task facts:rules` (fetch_wiki.py --export-rules)."""
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "rules.json")
            with contextlib.redirect_stdout(io.StringIO()):
                fetch_wiki.export_rules(path, argparse.Namespace(min_chars=140, max_chars=550, min_score=3))
            fresh = json.loads(Path(path).read_text(encoding="utf-8"))
        shipped = json.loads(Path(f"{APP}/data/factRules.json").read_text(encoding="utf-8"))
        self.assertEqual(shipped, fresh, "factRules.json is out of date: run `task facts:rules`")

    def test_app_hint_stopwords_match_the_pipeline(self):
        import build_hints

        source = Path(f"{APP}/services/hints.ts").read_text(encoding="utf-8")
        block = re.search(r"const STOPWORDS = new Set\(\s*`([^`]*)`", source).group(1)
        self.assertEqual(set(block.split()), build_hints.STOPWORDS)


if __name__ == "__main__":
    unittest.main()

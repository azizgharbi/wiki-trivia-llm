"""Checks on the facts the APK ships (mobile/src/data/wikiFacts.json, written by sync_facts.sh).
They run over every fact and question, so a pipeline bug shows up here before it reaches a player."""

import collections
import hashlib
import json
import os
import re
import unittest

import fetch_wiki

APP_FACTS = "mobile/src/data/wikiFacts.json"
HINTS = "hints.jsonl"
CURATED = "wiki_facts_curated.jsonl"


def load_app_facts():
    with open(APP_FACTS, encoding="utf-8") as f:
        return json.load(f)


def mentions(text: str, phrase: str) -> bool:
    """`phrase` as whole words in `text`, ignoring case."""
    return re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", text, re.IGNORECASE) is not None


class AppFactsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.facts = load_app_facts()

    def test_every_topic_has_facts(self):
        counts = collections.Counter(f["category"] for f in self.facts)
        for topic in fetch_wiki.CATEGORY_RULES:
            with self.subTest(topic):
                self.assertGreaterEqual(counts[topic], 100, f"{topic} has only {counts[topic]} facts")

    def test_facts_are_well_formed(self):
        for f in self.facts:
            self.assertIn(f["category"], fetch_wiki.CATEGORY_RULES, f["title"])
            self.assertTrue(f["title"].strip(), f)
            self.assertTrue(140 <= len(f["fact"]) <= 600, f"{f['title']}: {len(f['fact'])} characters")
            self.assertEqual(f["fact"].count("("), f["fact"].count(")"), f["title"])

    def test_no_two_facts_share_an_id(self):
        # The app remembers seen questions by "topic|title": a duplicate would be skipped as seen.
        ids = collections.Counter((f["category"], f["title"]) for f in self.facts)
        self.assertEqual([k for k, n in ids.items() if n > 1], [])

    def test_checked_questions_are_playable(self):
        problems = []
        for f in self.facts:
            for q in f.get("verified") or []:
                options = q["options"]
                where = f"{f['title']}: {q['question']}"
                if not q["question"].strip().endswith("?"):
                    problems.append(f"no question mark: {where}")
                if len(options) != 4 or len({o.lower() for o in options}) != 4:
                    problems.append(f"not 4 different options: {where}")
                if q["answer"] not in options:
                    problems.append(f"answer is not an option: {where}")
        self.assertEqual(problems[:10], [], f"{len(problems)} problems")

    def test_no_hint_gives_the_answer_away(self):
        leaks = [
            f"{f['title']}: {q['answer']!r} in {q['hint']!r}"
            for f in self.facts
            for q in f.get("verified") or []
            if q.get("hint") and mentions(q["hint"], q["answer"])
        ]
        self.assertEqual(leaks[:10], [], f"{len(leaks)} hints contain their answer")

    @unittest.skipUnless(os.path.exists(HINTS) and os.path.exists(CURATED), "no hints.jsonl yet")
    def test_every_written_hint_is_in_the_app(self):
        """After build_hints.py: `task facts:sync` merges hints.jsonl into the app's facts."""
        with open(HINTS, encoding="utf-8") as fh:
            hints = {json.loads(line)["key"] for line in fh if line.strip()}
        in_app = {
            hashlib.sha256(f"{q['question']}|{q['answer']}".encode("utf-8")).hexdigest()[:16]
            for f in self.facts
            for q in f.get("verified") or []
            if q.get("hint")
        }
        missing = hints - in_app
        with open(CURATED, encoding="utf-8") as fc:
            curated_keys = {
                hashlib.sha256(f"{q['question']}|{q['answer']}".encode("utf-8")).hexdigest()[:16]
                for line in fc if line.strip()
                for q in json.loads(line).get("verified") or []
            }
        # Hints for questions no longer in the curated facts don't count.
        missing &= curated_keys
        self.assertEqual(len(missing), 0, f"{len(missing)} hints not in the app: run `task facts:sync`")


if __name__ == "__main__":
    unittest.main()

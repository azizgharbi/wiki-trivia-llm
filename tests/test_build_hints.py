"""The code checks that drop teacher hints which give the answer away (build_hints.py)."""

import hashlib
import unittest
from pathlib import Path

from build_hints import distinctive_tokens, hint_key, rule_problem

OTTERBOX = {
    "question": "Which company acquired the protective smartphone case maker LifeProof in 2013?",
    "options": ["OtterBox", "Belkin", "Spigen", "Speck"],
    "answer": "OtterBox",
}
LEAKEY = {
    "question": "Where in south-west England did the Leakey family originally come from in the 1500s and 1600s?",
    "options": ["Wiltshire and Gloucestershire", "Hampshire and Sussex", "Somerset and Devon", "Cornwall and Dorset"],
    "answer": "Somerset and Devon",
}
HASTINGS = {
    "question": "In which year did the Battle of Hastings take place?",
    "options": ["1066", "1215", "1415", "1588"],
    "answer": "1066",
}


class RuleProblemTest(unittest.TestCase):
    def test_accepts_a_good_clue(self):
        self.assertIsNone(rule_problem("Picture a Colorado firm famous for rugged 'Defender' cases buying a waterproof rival.", OTTERBOX))
        self.assertIsNone(rule_problem("Think cream teas and the moors where Hound of the Baskervilles was set.", LEAKEY))

    def test_rejects_the_answer(self):
        self.assertEqual(rule_problem("The buyer was Otterbox, of course!", OTTERBOX), "answer_in_hint")
        self.assertEqual(rule_problem("The year was 1066.", HASTINGS), "answer_in_hint")

    def test_rejects_a_distinctive_word_of_the_answer(self):
        self.assertEqual(rule_problem("Somersetshire cider country, and further west.", LEAKEY), "answer_word_in_hint")

    def test_rejects_letter_and_option_tricks(self):
        self.assertEqual(rule_problem("It starts with the name of a playful river animal.", OTTERBOX), "banned_phrase")
        self.assertEqual(rule_problem("Option A looks good to me today.", HASTINGS), "banned_phrase")
        self.assertEqual(rule_problem("Hint: it is a seven-letter company name.", OTTERBOX), "banned_phrase")

    def test_rejects_bad_lengths(self):
        self.assertEqual(rule_problem("Short", HASTINGS), "length")
        self.assertEqual(rule_problem("word " * 40, HASTINGS), "length")


class DistinctiveTokensTest(unittest.TestCase):
    def test_words_the_player_cannot_already_see(self):
        self.assertEqual(distinctive_tokens(OTTERBOX), ["otterbox"])
        self.assertEqual(distinctive_tokens(LEAKEY), ["somerset", "devon"])
        self.assertEqual(distinctive_tokens(HASTINGS), ["1066"])

    def test_skips_words_in_the_question_or_wrong_options(self):
        item = {"question": "Which battle ended the war?", "options": ["Battle of Hastings", "Battle of York", "B", "C"], "answer": "Battle of Hastings"}
        self.assertEqual(distinctive_tokens(item), ["hastings"])


class HintKeyTest(unittest.TestCase):
    def test_key_of_question_and_answer(self):
        expected = hashlib.sha256("Q?|A".encode("utf-8")).hexdigest()[:16]
        self.assertEqual(hint_key({"question": "Q?", "answer": "A"}), expected)

    def test_sync_script_uses_the_same_key(self):
        # mobile/scripts/sync_facts.sh merges hints.jsonl into the app's facts with this key.
        script = Path("mobile/scripts/sync_facts.sh").read_text(encoding="utf-8")
        self.assertIn("hashlib.sha256((q['question'] + '|' + q['answer']).encode('utf-8')).hexdigest()[:16]", script)


if __name__ == "__main__":
    unittest.main()

"""The rule checks for teacher-written questions (build_dataset_v2.py)."""

import unittest

from build_dataset_v2 import check_rules, fact_key, norm_words

GOOD = {
    "question": "Which play by Gail Louw has been staged at the Sydney Opera House?",
    "options": ["Blonde Poison", "Silent Witness", "Broken Glass", "Dark Waters"],
    "answer": "Blonde Poison",
}


def with_changes(**changes):
    return {**GOOD, **changes}


class CheckRulesTest(unittest.TestCase):
    def test_accepts_and_normalizes_a_good_question(self):
        item, problem = check_rules(with_changes(question="  Which play by Gail Louw   has been staged at the Sydney Opera House?"))
        self.assertIsNone(problem)
        self.assertEqual(item["question"], GOOD["question"])
        self.assertEqual(item["answer"], "Blonde Poison")

    def test_matches_the_answer_without_regard_to_case(self):
        item, problem = check_rules(with_changes(answer="blonde poison"))
        self.assertIsNone(problem)
        self.assertEqual(item["answer"], "Blonde Poison")

    def test_rejections(self):
        cases = {
            "question_shape": with_changes(question="Name the play staged at the Sydney Opera House"),
            "question_meta_reference": with_changes(question="According to the passage, which play was staged at the Sydney Opera House?"),
            "option_shape": with_changes(options=["Blonde Poison", "Silent Witness", "Broken Glass"]),
            "meta_option": with_changes(options=["Blonde Poison", "Silent Witness", "Broken Glass", "All of the above"]),
            "duplicate_options": with_changes(options=["Blonde Poison", "blonde poison", "Broken Glass", "Dark Waters"]),
            "answer_not_in_options": with_changes(answer="Hamlet"),
            "answer_leaked_in_question": with_changes(question="Was Blonde Poison the Gail Louw play staged at the Sydney Opera House?"),
        }
        for expected, item in cases.items():
            with self.subTest(expected):
                self.assertEqual(check_rules(item), (None, expected))


class HelpersTest(unittest.TestCase):
    def test_norm_words(self):
        self.assertEqual(norm_words("  The Beatles' “Hey Jude”!  "), "the beatles hey jude")

    def test_fact_key_is_stable_and_short(self):
        row = {"category": "Arts", "title": "Gail Louw", "fact": "Gail Louw is a playwright."}
        self.assertEqual(fact_key(row), fact_key(dict(row)))
        self.assertEqual(len(fact_key(row)), 16)
        self.assertNotEqual(fact_key(row), fact_key({**row, "category": "Music"}))


if __name__ == "__main__":
    unittest.main()

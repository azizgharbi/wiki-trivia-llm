"""Cleaning Wikipedia leads and filing them by topic (fetch_wiki.py)."""

import collections
import unittest

from fetch_wiki import CATEGORY_RULES, classify_fact, clean_paragraph, is_bad_title, restore_subject

SPORTS_TEXT = (
    "Paul Schudel is a former American football coach. He was the head coach of the Ball State "
    "Cardinals football team, and his teams won two Mid-American Conference championships."
)


class RestoreSubjectTest(unittest.TestCase):
    def test_puts_the_title_back(self):
        self.assertEqual(
            restore_subject("Tteokbokki (food)", "is a popular Korean food."),
            "Tteokbokki is a popular Korean food.",
        )

    def test_no_space_before_a_comma(self):
        self.assertEqual(
            restore_subject("Tteokbokki", ", or simmered rice cake, is a Korean food."),
            "Tteokbokki, or simmered rice cake, is a Korean food.",
        )

    def test_leaves_a_complete_lead_alone(self):
        self.assertEqual(restore_subject("Abbey Road", "Abbey Road is an album."), "Abbey Road is an album.")


class TitlesTest(unittest.TestCase):
    def test_bad_titles(self):
        for title in ["List of rivers of France", "Mercury (disambiguation)", "1066", "March 3", ""]:
            with self.subTest(title):
                self.assertTrue(is_bad_title(title))

    def test_good_titles(self):
        for title in ["Battle of Hastings", "Abbey Road"]:
            with self.subTest(title):
                self.assertFalse(is_bad_title(title))


class CleanParagraphTest(unittest.TestCase):
    def test_removes_empty_parentheticals_left_by_templates(self):
        text = (
            "Aristotle (; 384–322 BC) was an Ancient Greek philosopher and polymath. "
            "His writings cover a broad range of subjects spanning the natural sciences and philosophy."
        )
        self.assertTrue(clean_paragraph(text).startswith("Aristotle (384–322 BC) was an Ancient Greek"))

    def test_rejects_a_single_sentence(self):
        self.assertIsNone(clean_paragraph("Aristotle was an Ancient Greek philosopher and polymath of note."))

    def test_rejects_unbalanced_parentheses(self):
        text = (
            "The castle (built in 1290 was the seat of the counts for three hundred years. "
            "It was rebuilt after a fire in the sixteenth century by the family."
        )
        self.assertIsNone(clean_paragraph(text))


class ClassifyFactTest(unittest.TestCase):
    def test_files_a_sports_biography_under_sports(self):
        counts = collections.Counter()
        self.assertEqual(classify_fact("Paul Schudel", SPORTS_TEXT, counts, target_per_category=10), "Sports")

    def test_skips_a_full_topic(self):
        counts = collections.Counter({"Sports": 10})
        self.assertIsNone(classify_fact("Paul Schudel", SPORTS_TEXT, counts, target_per_category=10))

    def test_twelve_topics(self):
        self.assertEqual(len(CATEGORY_RULES), 12)


if __name__ == "__main__":
    unittest.main()

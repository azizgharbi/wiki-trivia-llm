"""Fetch clean, category-balanced Wikipedia facts for trivia dataset generation."""

import argparse
import json
import os
import random
import re
import sys
from collections import Counter
from typing import Dict, List, Optional, Tuple

from datasets import load_dataset
from tqdm import tqdm


# Each category has:
#   - strong: high-precision terms (weight 2)
#   - support: supporting domain terms (weight 1)
#   - exclude: patterns that indicate common false positives
CATEGORY_RULES: Dict[str, Dict[str, re.Pattern]] = {
    "History": {
        "strong": re.compile(
            r"\b(?:"
            r"ancient history|antiquity|archaeolog\w*|battle of|bronze age|civil war|"
            r"civilization\w*|cold war|colonialism|conquest|crusade\w*|dynasty|"
            r"emperor|empir(?:e|es)|feudal\w*|historian\w*|iron age|medieval|"
            r"mesopotamia|middle ages|monarch\w*|ottoman|pharaoh|prehistoric|"
            r"rebellion|reign(?:ed)?|roman republic|sultan\w*|treaty|world war"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"ancient|century|centuries|colonial|colony|historical|independence|"
            r"invasion|kingdom|military|revolution|ruler|siege|sovereign|statesman|"
            r"bc|bce|ad"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"order of the british empire|"
            r"science fiction|fictional|video game|board game|role-playing|"
            r"television series|tv series|studio album|debut album|single by|"
            r"film directed|drama film|comedy film|horror film|animated film|"
            r"novel by|comic book|manga|anime|software|operating system|"
            r"chemical element|minor planet|asteroid|constellation|spacecraft"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Sports": {
        "strong": re.compile(
            r"\b(?:"
            r"athlete\w*|athletics|badminton|baseball|basketball|boxing|"
            r"championship\w*|cricket(?:er)?|cycling|fifa|footballer|formula one|"
            r"golf(?:er)?|grand slam|gymnastics|ice hockey|major league|marathon|"
            r"mlb|motorsport|nba|ncaa|nfl|nhl|olympic\w*|paralympic\w*|"
            r"premier league|rugby|soccer|stadium|super bowl|swimming|tennis|"
            r"tournament\w*|track and field|triathlon|uefa|volleyball|world cup|"
            r"wrestling"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"coach(?:ed|ing)?|competition|division|goalkeeper|gold medal|league|"
            r"match(?:es)?|medal\w*|pitcher|playoff\w*|quarterback|racing|referee|"
            r"season|sport\w*|striker|team|trophy"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"delian league|hanseatic league|league of nations|political party|"
            r"video game|fictional|studio album|film directed|television series|"
            r"municipality|commune|species of"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Geometry": {
        "strong": re.compile(
            r"\b(?:"
            r"cartesian|circumference|collinear|congruen\w*|conic section|"
            r"convex hull|coplanar|ellipse|elliptical|euclidean|fractal\w*|"
            r"geometric\w*|geometry|hexagon\w*|hyperbola|hyperbolic|hyperplane|"
            r"hypotenuse|icosahedron|isometr\w*|manifold\w*|non-euclidean|"
            r"octagon\w*|octahedron|parabola|parallelogram|pentagon\w*|"
            r"perpendicular|platonic solid|polygon\w*|polyhedr\w*|pythagorean|"
            r"quadrilateral\w*|rhombus|tessellation|tetrahedron|topolog\w*|"
            r"trapezoid|triangle\w*|triangular|trigonometr\w*|voronoi"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"angle\w*|area|axiom|circle\w*|cone|cube|curvature|curve|cylinder|"
            r"diameter|dimension\w*|line segment|mathematic\w*|orthogonal|plane|"
            r"prism|pyramid|radius|sphere|spherical|symmetr\w*|theorem|vertex|"
            r"vertices|volume"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"arctic circle|antarctic circle|circle line|traffic circle|crop circle|"
            r"u\.s\. department of defense|anatom\w*|sphincter|organ in|"
            r"constellation|island|archipelago|germanic tribe|municipality|"
            r"commune|studio album|film directed|video game|fictional|song by|"
            r"band formed|species of|genus of"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Arts": {
        "strong": re.compile(
            r"\b(?:"
            r"art gallery|art museum|ballet|baroque|calligraphy|ceramics|"
            r"choreograph\w*|classical music|composer|concerto|cubis\w*|etching|"
            r"fine art\w*|fresco|impressionis\w*|lithograph\w*|modernis\w*|mural|"
            r"oil on canvas|opera|orchestra\w*|painter\w*|painting\w*|playwright|"
            r"pottery|printmaking|renaissance|sculptor\w*|sculpture\w*|sonata|"
            r"surrealis\w*|symphonic|symphony|visual art\w*|watercolor"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"architect\w*|artistic|artwork\w*|cathedral|exhibition|gallery|gothic|"
            r"literature|museum|neoclassical|novel\w*|poet\w*|portrait|statue|"
            r"theater|theatre"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"computer architecture|microarchitecture|software architecture|"
            r"instruction set|network architecture|system architecture|processor|"
            r"programming language|assembly language|video game|operating system|"
            r"algorithm|semiconductor|transistor|software"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Music": {
        "strong": re.compile(
            r"\b(?:"
            r"studio album|debut album|live album|compilation album|extended play|"
            r"record label|recording artist|singer-songwriter|singer|songwriter|rapper|"
            r"hip hop|hip-hop|rock band|pop band|punk rock|heavy metal|indie rock|"
            r"alternative rock|jazz|blues|country music|electronic music|rhythm and blues|"
            r"reggae|musician\w*|guitarist|bassist|drummer|keyboardist|vocalist|"
            r"billboard|grammy|discography|music video|concert tour|record producer"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"albums?|songs?|band|lyrics?|melod\w*|guitar\w*|piano|vocals?|"
            r"tour(?:ed|ing)?|charts?|charted|singles?|genre|records"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"video game|film directed|feature film|species of|genus of|"
            r"municipality|commune|village in|political party|software"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Films": {
        "strong": re.compile(
            r"\b(?:"
            r"feature film|film directed|directed by|drama film|comedy film|"
            r"horror film|thriller film|action film|animated film|documentary film|"
            r"science fiction film|romance film|crime film|war film|western film|"
            r"musical film|short film|silent film|box office|screenplay|screenwriter|"
            r"cinematograph\w*|filmmaker\w*|film festival|academy awards?|oscars|"
            r"oscar[- ](?:nominated|winning|nomination)|"
            r"golden globe|bafta|cannes|sundance|hollywood|bollywood|motion picture|"
            r"theatrical release|film adaptation|film studio|starring"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"films?|movies?|actors?|actress(?:es)?|director|producer|cast|"
            r"premiered?|cinema\w*|sequel|remake|roles?|characters?|plot"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"video game|studio album|debut album|television series|tv series|"
            r"sitcom|soap opera|species of|genus of|municipality|commune|village in"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Technology": {
        "strong": re.compile(
            r"\b(?:"
            r"software|hardware|computers?|computing|computer science|"
            r"programming language|source code|open[- ]source|operating system|"
            r"microprocessor\w*|semiconductor\w*|transistors?|integrated circuits?|"
            r"microchips?|internet|world wide web|web browser|search engine|"
            r"smartphones?|mobile phones?|telecommunications?|artificial intelligence|"
            r"machine learning|neural networks?|algorithms?|encryption|cryptograph\w*|"
            r"databases?|compilers?|silicon valley|electronics?|robots?|robotics|"
            r"invent(?:ed|or|ors|ion|ions)|patent(?:s|ed)?|spacecraft|"
            r"video game consoles?|engineer(?:s|ing)?"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"technolog\w*|digital|devices?|networks?|data|electric\w*|machines?|"
            r"wireless|chips?|memory|processors?|programm\w*|circuits?|protocols?|"
            r"interface|firmware|servers?|online|web"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"video game(?! consoles?)|radio station|television station|tv station|"
            r"railway station|metro station|electronic music|electronic dance|"
            r"electronica|studio album|film directed|institute of technology|"
            r"university of technology|species of|genus of|municipality|commune|"
            r"village in|political party"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Science": {
        "strong": re.compile(
            r"\b(?:"
            r"physicists?|physics|chemists?|chemistry|chemical compounds?|biologists?|"
            r"biology|biological|botan\w*|zoolog\w*|ecolog\w*|genetics?|genetic|genomes?|"
            r"dna|rna|proteins?|enzymes?|molecules?|molecular|atoms?|atomic|electrons?|"
            r"protons?|neutrons?|quantum|particle physics|astronom\w*|astrophysic\w*|"
            r"galax(?:y|ies)|nebulae?|black holes?|exoplanets?|supernovae?|"
            r"neuroscien\w*|evolution(?:ary)?|photosynthesis|bacteri(?:um|a|al)|"
            r"viruses|virus|vaccines?|geolog\w*|volcan\w*|tectonic\w*|meteorolog\w*|"
            r"scientists?|nobel prize in (?:physics|chemistry|physiology or medicine)|"
            r"periodic table|chemical elements?|isotopes?|thermodynamic\w*|relativity|"
            r"dinosaurs?|paleontolog\w*|palaeontolog\w*"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"scien\w*|research\w*|theory|theories|discover\w*|species|cells?|"
            r"organisms?|planets?|orbit\w*|telescopes?|energy|mass|reactions?|"
            r"compounds?|minerals?|fossils?|climate|experiment\w*|laborator\w*|"
            r"hypothes\w*|elements?|professor|journal"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"computer virus\w*|science fiction|fictional|video game|board game|"
            r"studio album|debut album|single by|film directed|television series|"
            r"tv series|political scien\w*|social scien\w*|computer scien\w*|"
            r"species of|genus of|municipality|commune|village in|political party|"
            r"footballer|band formed"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Pop Culture": {
        "strong": re.compile(
            r"\b(?:"
            r"internet memes?|memes?|viral videos?|went viral|youtubers?|youtube channel|"
            r"influencers?|tiktok|instagram|social media personalit(?:y|ies)|"
            r"internet celebrit(?:y|ies)|celebrit(?:y|ies)|video games?|comic books?|"
            r"comics|superheroe?s?|anime|manga|cosplay\w*|fandoms?|fan fiction|"
            r"pop culture|popular culture|toy lines?|action figures?|board games?|"
            r"trading cards?|theme parks?|mascots?|emojis?|catchphrases?|"
            r"media franchises?|marvel comics|dc comics|pokémon|pokemon|nintendo|"
            r"playstation|xbox|barbie|lego|walt disney|star wars|harry potter"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"fans?|fanbase|popular|followers|subscribers|viral|trends?|trending|"
            r"merchandise|cult following|games?|gaming|characters?|series|streaming|"
            r"online|internet|websites?|magazines?|tabloids?|fashion|brands?|icons?|"
            r"iconic|parod(?:y|ies)|spin-offs?|sequels?|franchises?|players?"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"studio album|debut album|single by|song by|film directed|feature film|"
            r"drama film|comedy film|horror film|animated film|television series|"
            r"tv series|sitcom|species of|genus of|municipality|commune|village in|"
            r"political party|footballer|olympic\w*"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Television": {
        "strong": re.compile(
            r"\b(?:"
            r"television series|tv series|television shows?|tv shows?|sitcoms?|"
            r"soap operas?|miniseries|mini-series|talk shows?|game shows?|"
            r"reality (?:television|tv)|television programs?|television programmes?|"
            r"television films?|tv films?|television networks?|tv networks?|"
            r"television channels?|tv channels?|broadcast networks?|showrunners?|"
            r"emmy awards?|primetime emmy|prime time|primetime|telenovelas?|"
            r"web series|streaming series|netflix|hbo|bbc one|bbc two|nbc|cbs|"
            r"american broadcasting company|fox network|aired on|premiered on"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"episodes?|seasons?|series|aired|airing|broadcast\w*|networks?|channels?|"
            r"presenters?|host(?:ed|s)?|viewers|ratings|cast|starring|actors?|"
            r"actress(?:es)?|pilot|spin-offs?|syndicat\w*|streaming|renewed|"
            r"cancell?ed|finale|television|tv"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"radio station|radio programs?|radio programmes?|television station|"
            r"tv station|film directed|feature film|studio album|debut album|"
            r"video game|species of|genus of|municipality|commune|village in|"
            r"political party"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Literature": {
        "strong": re.compile(
            r"\b(?:"
            r"novels?|novelists?|novellas?|poets?|poetry|poems?|short stor(?:y|ies)|"
            r"literary|literature|memoirs?|autobiograph\w*|anthology|anthologies|"
            r"sonnets?|epic poems?|playwrights?|dramatists?|booker prize|"
            r"pulitzer prize for fiction|nobel prize in literature|hugo awards?|"
            r"nebula awards?|fairy tales?|folk tales?|fables?|essayists?|book series|"
            r"children's books?|picture books?|graphic novels?"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"authors?|writers?|written|wrote|books?|published|publishers?|"
            r"publication|fiction|chapters?|protagonist|characters?|editions?|"
            r"translat\w*|bestsell\w*|best-selling|prize|verse|essays?|biograph\w*|"
            r"genre|trilogy|sequel|series"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"studio album|debut album|single by|song by|video game|species of|"
            r"genus of|municipality|commune|village in|political party|software"
            r")\b",
            re.IGNORECASE,
        ),
    },
    "Food": {
        "strong": re.compile(
            r"\b(?:"
            r"cuisines?|dish(?:es)?|recipes?|ingredients?|culinary|cookbooks?|chefs?|"
            r"restaurants?|bakery|bakeries|pastr(?:y|ies)|desserts?|cakes?|breads?|"
            r"cheeses?|sauces?|soups?|stews?|salads?|sandwich(?:es)?|noodles?|"
            r"dumplings?|curry|curries|condiments?|confectioner(?:y|ies)?|chocolates?|"
            r"candy|candies|snack foods?|beverages?|wines?|winer(?:y|ies)|beers?|"
            r"brewer(?:y|ies)|whiske?ys?|liqueurs?|cocktails?|coffee|foods?|"
            r"street food|fast food|michelin stars?|delicac(?:y|ies)|cooking|"
            r"baked goods"
            r")\b",
            re.IGNORECASE,
        ),
        "support": re.compile(
            r"\b(?:"
            r"cook(?:ed|s)?|bak(?:ed|ing)|fried|frying|grilled|roasted|boiled|"
            r"flavou?r\w*|tast(?:e|es|y)|sweet|spic(?:e|es|y)|meat|beef|pork|chicken|"
            r"fish|rice|wheat|flour|sugar|milk|butter|eggs?|fruits?|vegetables?|tea|"
            r"served|eaten|traditional|brands?|drinks?|alcohol\w*|menu"
            r")\b",
            re.IGNORECASE,
        ),
        "exclude": re.compile(
            r"\b(?:"
            r"species of|genus of|municipality|commune|village in|political party|"
            r"studio album|debut album|single by|song by|film directed|"
            r"television series|tv series|video game|software|satellite dish|"
            r"dish network"
            r")\b",
            re.IGNORECASE,
        ),
    },
}

BAD_TITLE_PREFIXES = (
    "List of ",
    "Index of ",
    "Outline of ",
    "Timeline of ",
    "Glossary of ",
    "Category:",
    "Template:",
    "Portal:",
    "Wikipedia:",
)

BAD_PARA_PATTERNS = re.compile(
    r"(?:may refer to|primarily refers to|commonly refers to|can refer to|"
    r"usually refers to|refers to:|is a list of|are lists of)",
    re.IGNORECASE,
)

# Topics that don't belong in a game for ages 13 and up: sexual content, swearing (often in
# band and film titles) and hard drugs. War and crime in historical facts stay. The app applies
# the same rule (via factRules.json) to the bundled facts, downloaded articles and the questions
# its model writes. Word boundaries keep names like Pornichet, Scunthorpe, Bitche, Penistone,
# Slutsky, "rapeseed" and "heroine" out of it. Shared with JavaScript: no Python-only syntax.
MATURE_RE = re.compile(
    r"\b(?:porn(?!ic)\w*|\w*fuck\w*|erotic\w*|prostitut\w*|brothels?|strip ?clubs?|strippers?|"
    r"orgasm\w*|masturbat\w*|fetish\w*|bdsm|incest\w*|pa?edophil\w*|molest\w*|"
    r"child (?:abuse|sexual abuse)|rap(?:e|ed|es|ing|ist|ists)|"
    r"sexual(?:ly)? (?:abuse\w*|assault\w*|violence|harass\w*|exploit\w*|content|intercourse|"
    r"activity|acts?)|sex (?:work\w*|abuse|trafficking|scandals?|offen\w*|tapes?|toys?|acts?|"
    r"slaves?)|testic\w*|genital\w*|penis(?:es)?|vagina\w*|nud(?:e|es|ity|ist|ists|ism)|"
    r"cocaine|heroin|methamphetamine|crystal meth|overdos(?:e|ed|es|ing)|"
    r"shit(?:s|ty|post\w*|head\w*)?|cunts?|bitch(?:es|y)?|bastards?|whores?|sluts?)\b",
    re.IGNORECASE,
)

# A lead whose subject was a stripped template, e.g. "is a platform video game ..." or
# ", or simmered rice cake, is ...": the article title is put back in front.
LEADING_FRAGMENT_RE = re.compile(r"^(?:[,;:]|(?:is|was|are|were|or|and|also|has|had)\b)")


def restore_subject(title: str, paragraph: str) -> str:
    """Puts the title back in front of a lead that lost its subject (see LEADING_FRAGMENT_RE)."""
    if not LEADING_FRAGMENT_RE.match(paragraph):
        return paragraph
    subject = re.sub(r"\s*\([^)]*\)$", "", title)  # "Tteokbokki (food)" -> "Tteokbokki"
    return f"{subject}{'' if paragraph[0] in ',;:' else ' '}{paragraph}"


# Broken stripped-link / stripped-template artifacts in Wikimedia dumps
BROKEN_HOLE_RE = re.compile(
    r"(?:,\s*,|\b(?:the|a|an|in|at|of|from|by|to|for|with|as)\s*[,;.]|\(\s*[,;:]\s*\))"
)
DATE_TITLE_RE = re.compile(
    r"^(?:\d{1,4}(?:\s*(?:BC|BCE|AD|CE))?|(?:January|February|March|April|May|June|"
    r"July|August|September|October|November|December)\s+\d{1,2})$",
    re.IGNORECASE,
)


def is_bad_title(title: str) -> bool:
    """Filter out list, disambiguation, meta, and pure date pages."""
    t = title.strip()
    if not t:
        return True
    if "(disambiguation)" in t.lower():
        return True
    if t.startswith(BAD_TITLE_PREFIXES):
        return True
    if DATE_TITLE_RE.match(t):
        return True
    return False


def clean_paragraph(text: str) -> Optional[str]:
    """Extract and sanitize the lead paragraph of a Wikipedia article."""
    lead_block = text.strip().split("\n\n")[0].strip()
    if not lead_block:
        return None
    if BAD_PARA_PATTERNS.search(lead_block):
        return None

    # Reject list/disambiguation blocks where subsequent lines are indented bullets
    lines = lead_block.split("\n")
    if any(line.startswith((" ", "\t", "*", "-", "•")) for line in lines[1:]):
        return None

    # Join prose lines separated by a single newline (common in Wikimedia lead sections)
    first_para = " ".join(line.strip() for line in lines if line.strip())

    # Normalize unicode whitespace and zero-width characters
    cleaned = first_para.replace("\u00a0", " ").replace("\u200b", "")

    # Iteratively strip empty or punctuation-only parentheticals left by stripped IPA/foreign templates
    prev = None
    while prev != cleaned:
        prev = cleaned
        cleaned = re.sub(r"\(\s*[;:,/\-–—\s]*\)", "", cleaned)
        # Clean leading punctuation inside parentheses like "(; 384–322 BC)" -> "(384–322 BC)"
        cleaned = re.sub(r"\(\s*[;:,]+\s*", "(", cleaned)
        # Clean trailing punctuation inside parentheses like "(1809–1865; )" -> "(1809–1865)"
        cleaned = re.sub(r"\s*[;:,]+\s*\)", ")", cleaned)
        # Clean repeated punctuation like ", ;" or "; ;"
        cleaned = re.sub(r"[,;]\s*;", ";", cleaned)

    # Fix spacing around punctuation and collapse whitespace
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\s+([,.;:!?])", r"\1", cleaned)
    cleaned = re.sub(r"\(\s+", "(", cleaned)
    cleaned = re.sub(r"\s+\)", ")", cleaned)
    cleaned = cleaned.strip()

    # Reject unbalanced parentheses or obvious missing-template holes
    if cleaned.count("(") != cleaned.count(")"):
        return None
    if BROKEN_HOLE_RE.search(cleaned):
        return None

    # Require at least two sentences for richer trivia context
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", cleaned) if len(s) > 20]
    if len(sentences) < 2:
        return None

    return cleaned


def classify_fact(
    title: str,
    paragraph: str,
    counts: Dict[str, int],
    target_per_category: int,
    min_score: int = 3,
) -> Optional[str]:
    """Score a paragraph across all categories and accept only if its true best category still needs facts."""
    combined = f"{title}. {paragraph}"
    scores: List[Tuple[int, int, str]] = []

    for cat, rules in CATEGORY_RULES.items():
        if rules["exclude"].search(combined):
            continue

        strong_hits = {m.group(0).lower() for m in rules["strong"].finditer(combined)}
        support_hits = {m.group(0).lower() for m in rules["support"].finditer(combined)}
        # Require at least one strong domain anchor so generic words alone don't trigger a match
        if not strong_hits:
            continue

        score = 2 * len(strong_hits) + len(support_hits)
        if score >= min_score:
            # Prefer highest score, then least-filled category on ties
            scores.append((score, -counts[cat], cat))

    if not scores:
        return None

    scores.sort(reverse=True)
    best_cat = scores[0][2]
    # Only accept if the article's true best category still has quota remaining
    # (prevents e.g. a basketball player from leaking into Arts once Sports is full)
    if counts[best_cat] >= target_per_category:
        return None
    return best_cat


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch clean, category-balanced Wikipedia facts for trivia fine-tuning."
    )
    parser.add_argument(
        "--per-category",
        type=int,
        default=200,
        help="Number of facts to collect per category (default: 200).",
    )
    parser.add_argument(
        "--categories",
        nargs="+",
        choices=list(CATEGORY_RULES.keys()),
        default=None,
        help=(
            "Only collect these categories (default: all). Articles whose best match is "
            "another category are skipped rather than filed under a weaker match."
        ),
    )
    parser.add_argument(
        "--append",
        action="store_true",
        help=(
            "Keep the facts already in --output, skip their titles, and add the newly "
            "collected facts after them (e.g. --append --categories Music Films Technology)."
        ),
    )
    parser.add_argument(
        "--output",
        type=str,
        default="wiki_facts.jsonl",
        help="Output JSONL file path (default: wiki_facts.jsonl).",
    )
    parser.add_argument(
        "--exclude",
        nargs="+",
        default=[],
        help=(
            "Skip articles whose titles are already in these JSONL files (e.g. "
            "--output wiki_facts_more.jsonl --exclude wiki_facts.jsonl)."
        ),
    )
    parser.add_argument(
        "--export-rules",
        type=str,
        default="",
        help=(
            "Write the category and cleaning rules as JSON (for the app's online facts, "
            "mobile/src/data/factRules.json) and exit."
        ),
    )
    parser.add_argument(
        "--max-scanned",
        type=int,
        default=0,
        help="Stop after scanning this many articles, even if some categories are short (default: no limit).",
    )
    parser.add_argument(
        "--min-chars",
        type=int,
        default=140,
        help="Minimum cleaned paragraph length in characters (default: 140).",
    )
    parser.add_argument(
        "--max-chars",
        type=int,
        default=550,
        help="Maximum cleaned paragraph length in characters (default: 550).",
    )
    parser.add_argument(
        "--min-score",
        type=int,
        default=3,
        help="Minimum category match score (default: 3; requires 1 strong + 1 supporting or 2 strong hits).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for streaming shuffle (default: 42).",
    )
    parser.add_argument(
        "--shuffle-buffer",
        type=int,
        default=10_000,
        help="Streaming shuffle buffer size to avoid A-Z bias (default: 10000).",
    )
    parser.add_argument(
        "--dataset-config",
        type=str,
        default="20231101.en",
        help="Wikimedia Wikipedia dataset config (default: 20231101.en).",
    )
    return parser.parse_args()


def export_rules(path: str, args: argparse.Namespace) -> None:
    """The same rules as JSON, so the app files the facts it downloads exactly like this script.
    The patterns use no Python-only syntax; the app compiles them with the "i" flag where noted."""
    def pattern(p: re.Pattern) -> Dict[str, object]:
        return {"source": p.pattern, "ignoreCase": bool(p.flags & re.IGNORECASE)}

    rules = {
        "categories": {
            cat: {kind: pattern(p) for kind, p in r.items()} for cat, r in CATEGORY_RULES.items()
        },
        "badTitlePrefixes": list(BAD_TITLE_PREFIXES),
        "badParagraph": pattern(BAD_PARA_PATTERNS),
        "brokenHole": pattern(BROKEN_HOLE_RE),
        "dateTitle": pattern(DATE_TITLE_RE),
        "leadingFragment": pattern(LEADING_FRAGMENT_RE),
        "mature": pattern(MATURE_RE),
        "minChars": args.min_chars,
        "maxChars": args.max_chars,
        "minScore": args.min_score,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(rules, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Wrote the rules to {path}")


def main() -> None:
    args = parse_args()
    if args.export_rules:
        export_rules(args.export_rules, args)
        return
    categories = list(CATEGORY_RULES.keys())
    wanted = args.categories or categories
    # Categories we are not collecting start out "full", so classify_fact() rejects articles
    # whose best match is one of them instead of filing them under a weaker category.
    counts: Dict[str, int] = {
        cat: 0 if cat in wanted else args.per_category for cat in categories
    }

    existing: List[dict] = []
    if args.append and os.path.exists(args.output):
        with open(args.output, "r", encoding="utf-8") as f:
            existing = [json.loads(line) for line in f if line.strip()]
        print(f"Keeping {len(existing)} existing facts from {args.output}.")
    seen_titles = {item["title"] for item in existing}
    for path in args.exclude:
        with open(path, "r", encoding="utf-8") as f:
            seen_titles.update(json.loads(line)["title"] for line in f if line.strip())
    if args.exclude:
        print(f"Skipping {len(seen_titles)} titles already in {', '.join(args.exclude)}.")
    total_target = args.per_category * len(wanted)

    ds = load_dataset(
        "wikimedia/wikipedia",
        args.dataset_config,
        split="train",
        streaming=True,
    )
    if args.shuffle_buffer > 0:
        ds = ds.shuffle(seed=args.seed, buffer_size=args.shuffle_buffer)

    collected = []
    scanned = 0

    with tqdm(total=total_target, desc="Collecting facts", unit="fact") as pbar:
        for row in ds:
            if all(counts[c] >= args.per_category for c in wanted):
                break
            if args.max_scanned and scanned >= args.max_scanned:
                print(f"\nStopped after scanning {scanned:,} articles (--max-scanned).")
                break
            scanned += 1

            title = row.get("title", "").strip()
            if title in seen_titles or is_bad_title(title):
                continue

            cleaned = clean_paragraph(row.get("text", ""))
            if cleaned is None:
                continue
            cleaned = restore_subject(title, cleaned)
            if not (args.min_chars <= len(cleaned) <= args.max_chars):
                continue
            if MATURE_RE.search(f"{title}. {cleaned}"):
                continue

            cat = classify_fact(
                title=title,
                paragraph=cleaned,
                counts=counts,
                target_per_category=args.per_category,
                min_score=args.min_score,
            )
            if cat is None:
                continue

            seen_titles.add(title)
            counts[cat] += 1
            collected.append(
                {
                    "category": cat,
                    "title": title,
                    "fact": cleaned,
                }
            )
            pbar.update(1)
            pbar.set_postfix(**{c: counts[c] for c in wanted})

    rng = random.Random(args.seed)
    rng.shuffle(collected)

    all_facts = existing + collected
    with open(args.output, "w", encoding="utf-8") as out:
        for item in all_facts:
            out.write(json.dumps(item, ensure_ascii=False) + "\n")

    first_letters = Counter(item["title"][0].upper() for item in all_facts if item["title"])
    print(
        f"\nSaved {len(all_facts)} facts to {args.output} ({len(collected)} new, "
        f"scanned {scanned:,} articles)."
    )
    print("Category counts:", dict(Counter(item["category"] for item in all_facts)))
    print(f"Title diversity: {len(first_letters)} distinct starting characters.")


if __name__ == "__main__":
    main()
    # Leaving the streaming dataset early can leave a pyarrow worker blocked in an HTTPS read,
    # which hangs interpreter shutdown indefinitely. Everything is written by now, so exit hard.
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)

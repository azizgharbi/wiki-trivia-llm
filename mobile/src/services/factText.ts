import rawRules from '../data/factRules.json';
import { CATEGORIES, Category } from '../types/trivia';

/**
 * Turns a Wikipedia article's intro into a trivia fact and files it under a topic, with the same
 * rules fetch_wiki.py used for the bundled facts (exported to factRules.json by
 * `fetch_wiki.py --export-rules`), so downloaded facts look like the ones the model trained on.
 */

interface PatternSpec {
  source: string;
  ignoreCase: boolean;
}

interface FactRules {
  categories: Record<string, { strong: PatternSpec; support: PatternSpec; exclude: PatternSpec }>;
  badTitlePrefixes: string[];
  badParagraph: PatternSpec;
  brokenHole: PatternSpec;
  dateTitle: PatternSpec;
  leadingFragment: PatternSpec;
  mature?: PatternSpec;
  minChars: number;
  maxChars: number;
  minScore: number;
}

const rules = rawRules as FactRules;

function compile(spec: PatternSpec, global = false): RegExp {
  return new RegExp(spec.source, `${spec.ignoreCase ? 'i' : ''}${global ? 'g' : ''}`);
}

// A topic without rules (factRules.json older than CATEGORIES) just never matches.
const CATEGORY_RULES = CATEGORIES.filter((category) => rules.categories[category]).map((category) => {
  const r = rules.categories[category];
  return {
    category,
    strong: compile(r.strong, true),
    support: compile(r.support, true),
    exclude: compile(r.exclude),
  };
});
const BAD_PARAGRAPH = compile(rules.badParagraph);
const BROKEN_HOLE = compile(rules.brokenHole);
const DATE_TITLE = compile(rules.dateTitle);
const LEADING_FRAGMENT = compile(rules.leadingFragment);
const MATURE = rules.mature ? compile(rules.mature) : null;

export const FACT_MIN_CHARS = rules.minChars;

/**
 * True if any of the texts touches a topic that doesn't belong in a game for ages 13 and up:
 * sexual content, swearing or hard drugs (fetch_wiki.py's MATURE_RE). The bundled facts are
 * already free of them (sync_facts.sh leaves them out); this screens downloaded articles and the
 * questions the model writes.
 */
export function isMature(...texts: (string | null | undefined)[]): boolean {
  return MATURE !== null && texts.some((text) => !!text && MATURE.test(text));
}
export const FACT_MAX_CHARS = rules.maxChars;

function distinctMatches(re: RegExp, text: string): Set<string> {
  const found = new Set<string>();
  re.lastIndex = 0;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    found.add(m[0].toLowerCase());
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return found;
}

/** List, index, disambiguation and pure date pages make no trivia. */
export function isBadTitle(title: string): boolean {
  const t = title.trim();
  if (!t || t.toLowerCase().includes('(disambiguation)')) return true;
  if (rules.badTitlePrefixes.some((prefix) => t.startsWith(prefix))) return true;
  return DATE_TITLE.test(t);
}

/**
 * The topic whose keywords the article matches best, or null when none matches well enough.
 * On a tie, `preferred` (the topic being played) wins if it is one of the best.
 */
export function classifyFact(title: string, fact: string, preferred?: Category): Category | null {
  const combined = `${title}. ${fact}`;
  const scored: { category: Category; score: number }[] = [];
  for (const rule of CATEGORY_RULES) {
    if (rule.exclude.test(combined)) continue;
    const strong = distinctMatches(rule.strong, combined);
    // At least one strong domain word, so generic words alone don't decide the topic.
    if (strong.size === 0) continue;
    const score = 2 * strong.size + distinctMatches(rule.support, combined).size;
    if (score >= rules.minScore) scored.push({ category: rule.category, score });
  }
  if (scored.length === 0) return null;
  const top = Math.max(...scored.map((s) => s.score));
  const best = scored.filter((s) => s.score === top);
  return best.find((s) => s.category === preferred)?.category ?? best[0].category;
}

function splitSentences(text: string): string[] {
  return text.replace(/([.!?])\s+/g, '$1\u0001').split('\u0001');
}

// Parentheticals that plain-text API extracts keep but the dump text the model trained on
// didn't have: pronunciations and names in other scripts or languages, e.g.
// "(Irish: Cath na Bóinne IPA: [ˈkah ...])", "(/ˈbɔɪn/ BOYN)", "(listen)", "(秦朝)".
const NOISY_PARENTHETICAL =
  /\bIPA\b|pronounced|pronunciation|\blisten\b|\/[^/\s][^/]*\/|^\s*[A-Z][\w-]*(?:\s[A-Z]?[\w-]+)?\s?:|[^\u0000-ɏḀ-ỿ‐-‧′″₠-⃏−]/;

/** Drops each outermost (...) group whose content, nested groups included, is noise. */
function removeNoisyParentheticals(text: string): string {
  const s = text.replace(/\[[^[\]]*\]/g, '');
  let out = '';
  let depth = 0;
  let groupStart = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '(') {
      if (depth === 0) groupStart = i;
      depth += 1;
    } else if (ch === ')' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        const group = s.slice(groupStart, i + 1);
        if (!NOISY_PARENTHETICAL.test(group.slice(1, -1))) out += group;
      }
    } else if (depth === 0) {
      out += ch;
    }
  }
  // Unbalanced: keep the rest as it was (the fact is then rejected for unbalanced brackets).
  return depth > 0 ? out + s.slice(groupStart) : out;
}

/** The same clean-up fetch_wiki.py's clean_paragraph() applies. */
function tidy(text: string): string {
  let cleaned = text.replace(/ /g, ' ').replace(/​/g, '');
  for (let prev = ''; prev !== cleaned; ) {
    prev = cleaned;
    cleaned = cleaned.replace(/\(\s*[;:,/\-–—\s]*\)/g, '');
    cleaned = cleaned.replace(/\(\s*[;:,]+\s*/g, '(');
    cleaned = cleaned.replace(/\s*[;:,]+\s*\)/g, ')');
    cleaned = cleaned.replace(/[,;]\s*;/g, ';');
  }
  return cleaned
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
}

/** Whole sentences from the start of `text`, as many as fit in `maxChars`. */
function fitSentences(text: string, maxChars: number): string {
  let out = '';
  for (const sentence of splitSentences(text)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > maxChars) break;
    out = next;
  }
  return out;
}

/** Puts the title back in front of a lead that lost its subject ("is a platform game ..."). */
function restoreSubject(title: string, fact: string): string {
  if (!LEADING_FRAGMENT.test(fact)) return fact;
  const subject = title.replace(/\s*\([^)]*\)$/, '');
  return `${subject}${',;:'.includes(fact[0]) ? '' : ' '}${fact}`;
}

/**
 * A trivia fact from an article's plain-text intro: its first paragraph (plus the next one when
 * that is too short), cleaned like the bundled facts and cut to whole sentences that fit the
 * length the model was trained on. Null when the intro doesn't make a usable fact.
 */
export function factFromExtract(extract: string, title = ''): string | null {
  const paragraphs = extract
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0 || BAD_PARAGRAPH.test(paragraphs[0])) return null;

  let fact = '';
  for (const paragraph of paragraphs.slice(0, 2)) {
    fact = tidy(removeNoisyParentheticals(fact ? `${fact} ${paragraph}` : paragraph));
    const longEnough = fact.length >= rules.minChars && splitSentences(fact).filter((s) => s.length > 20).length >= 2;
    if (longEnough) break;
  }
  if (title) fact = restoreSubject(title, fact);
  if (fact.length > rules.maxChars) fact = fitSentences(fact, rules.maxChars);

  if (fact.length < rules.minChars || fact.length > rules.maxChars) return null;
  if ((fact.match(/\(/g) ?? []).length !== (fact.match(/\)/g) ?? []).length) return null;
  if (BROKEN_HOLE.test(fact)) return null;
  // At least two real sentences, like the bundled facts.
  if (splitSentences(fact).filter((s) => s.length > 20).length < 2) return null;
  return fact;
}

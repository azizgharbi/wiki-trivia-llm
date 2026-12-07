import * as FileSystem from 'expo-file-system';
import { CATEGORIES, Category, CategoryFilter, WikiFact } from '../types/trivia';
import { factBank, shuffle } from './factBank';
import { classifyFact, factFromExtract, isBadTitle, isMature } from './factText';
import { seenStore } from './seenStore';

/**
 * New facts from Wikipedia, for when the bundled checked questions run out: a search for one of
 * the topic's keywords at a random depth returns 20 articles with their intros, which are cleaned
 * and filed by topic with the same rules as the bundled facts. Facts are downloaded a few at a
 * time and kept on the phone, so some are ready even when the phone goes offline. An article is
 * never used twice, and the app keeps working without a connection.
 */

const API_URL = 'https://en.wikipedia.org/w/api.php';
// Wikimedia asks API clients to name themselves in the User-Agent.
const USER_AGENT = 'wikitrivia/1.8 (Android trivia game)';
const FILE = `${FileSystem.documentDirectory}online-facts.json`;

/** Searches that turn up articles for each topic; the topic rules then check every article. */
const SEARCH_TERMS: Record<Category, string[]> = {
  History: [
    'battle of', 'dynasty', 'empire', 'emperor', 'medieval', 'ancient history', 'archaeology',
    'civil war', 'treaty', 'rebellion', 'sultan', 'pharaoh', 'crusade', 'world war',
    'colonialism', 'monarch', 'bronze age', 'iron age', 'ottoman', 'roman republic',
    'middle ages', 'conquest', 'cold war', 'mesopotamia', 'feudal',
  ],
  Sports: [
    'footballer', 'olympic', 'world cup', 'basketball', 'baseball', 'cricketer', 'tennis',
    'boxing', 'rugby', 'ice hockey', 'formula one', 'marathon', 'swimming', 'championship',
    'stadium', 'tournament', 'athlete', 'wrestling', 'cycling', 'golfer', 'gymnastics',
    'volleyball', 'premier league', 'super bowl', 'grand slam', 'uefa', 'motorsport',
  ],
  Geometry: [
    'geometry', 'polyhedron', 'polygon', 'triangle', 'tessellation', 'euclidean', 'manifold',
    'topology', 'conic section', 'ellipse', 'fractal', 'hyperbolic geometry', 'trigonometry',
    'platonic solid', 'tetrahedron', 'icosahedron', 'pythagorean', 'convex hull', 'voronoi',
    'quadrilateral', 'parabola', 'geometric', 'non-euclidean', 'octahedron', 'hexagon',
  ],
  Arts: [
    'painter', 'sculptor', 'painting', 'sculpture', 'art museum', 'art gallery', 'ballet',
    'baroque', 'opera', 'composer', 'symphony', 'renaissance', 'impressionism', 'fresco',
    'playwright', 'watercolor', 'oil on canvas', 'concerto', 'printmaking', 'ceramics',
    'surrealism', 'cubism', 'mural', 'lithograph', 'choreographer',
  ],
  Music: [
    'studio album', 'debut album', 'singer-songwriter', 'rock band', 'hip hop', 'rapper', 'jazz',
    'blues', 'country music', 'heavy metal', 'punk rock', 'indie rock', 'alternative rock',
    'reggae', 'record label', 'guitarist', 'drummer', 'billboard', 'grammy', 'music video',
    'concert tour', 'record producer', 'live album', 'electronic music', 'rhythm and blues',
  ],
  Films: [
    'film directed', 'drama film', 'comedy film', 'horror film', 'thriller film', 'action film',
    'animated film', 'documentary film', 'science fiction film', 'romance film', 'crime film',
    'war film', 'western film', 'musical film', 'silent film', 'box office', 'screenplay',
    'academy award', 'golden globe', 'cannes', 'sundance', 'bollywood', 'film festival',
    'film adaptation', 'starring',
  ],
  Technology: [
    'software', 'computer', 'programming language', 'operating system', 'microprocessor',
    'semiconductor', 'transistor', 'integrated circuit', 'internet', 'web browser',
    'search engine', 'smartphone', 'telecommunications', 'artificial intelligence',
    'machine learning', 'neural network', 'algorithm', 'encryption', 'cryptography', 'database',
    'compiler', 'silicon valley', 'robotics', 'invention', 'video game console', 'spacecraft',
  ],
  Science: [
    'physics', 'chemistry', 'biology', 'astronomy', 'physicist', 'chemist', 'biologist',
    'molecule', 'quantum mechanics', 'galaxy', 'black hole', 'supernova', 'exoplanet', 'genetics',
    'protein', 'enzyme', 'evolution', 'geology', 'volcano', 'periodic table', 'isotope',
    'thermodynamics', 'relativity', 'nobel prize in physics', 'nobel prize in chemistry',
    'neuroscience', 'vaccine', 'bacteria', 'paleontology',
  ],
  Literature: [
    'novel', 'novelist', 'poet', 'poetry', 'short story', 'literary', 'memoir', 'autobiography',
    'anthology', 'sonnet', 'epic poem', 'playwright', 'booker prize', 'pulitzer prize for fiction',
    'nobel prize in literature', 'hugo award', 'fairy tale', 'fable', 'essayist',
    "children's book", 'graphic novel', 'novella', 'book series',
  ],
  Television: [
    'television series', 'sitcom', 'soap opera', 'miniseries', 'talk show', 'game show',
    'reality television', 'television program', 'television film', 'emmy award', 'telenovela',
    'web series', 'netflix', 'hbo', 'bbc one', 'nbc', 'cbs', 'aired on', 'showrunner',
    'television channel',
  ],
  'Pop Culture': [
    'video game', 'internet meme', 'youtuber', 'influencer', 'comic book', 'superhero', 'anime',
    'manga', 'cosplay', 'fandom', 'popular culture', 'action figure', 'board game',
    'trading card', 'theme park', 'mascot', 'emoji', 'catchphrase', 'media franchise', 'nintendo',
    'playstation', 'marvel comics', 'dc comics', 'pokemon', 'lego', 'barbie', 'celebrity',
  ],
  Food: [
    'cuisine', 'dish', 'recipe', 'culinary', 'chef', 'restaurant', 'bakery', 'pastry', 'dessert',
    'cheese', 'sauce', 'soup', 'noodle', 'dumpling', 'curry', 'chocolate', 'candy', 'beverage',
    'wine', 'brewery', 'whisky', 'cocktail', 'coffee', 'street food', 'fast food',
    'michelin star', 'delicacy',
  ],
};

/** Facts kept ready per topic; more are downloaded in the background below this. */
const READY_PER_TOPIC = 8;
/** At most this many are kept per topic (a search often finds facts for other topics too). */
const MAX_KEPT_PER_TOPIC = 30;
/** Skip articles almost nobody reads: fewer views than this in the last 30 days. */
const MIN_VIEWS_30_DAYS = 300;
const MAX_SEARCH_OFFSET = 600;
const REQUEST_TIMEOUT_MS = 10_000;
/** After a failed request (usually: no connection), don't try again for this long. */
const PAUSE_AFTER_FAILURE_MS = 60_000;

interface ApiPage {
  title?: string;
  missing?: boolean;
  extract?: string;
  pageprops?: Record<string, unknown>;
  pageviews?: Record<string, number | null>;
}

function query(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

function emptyReady(): Record<Category, WikiFact[]> {
  return Object.fromEntries(CATEGORIES.map((c) => [c, []])) as unknown as Record<Category, WikiFact[]>;
}

function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

class OnlineFacts {
  private ready = emptyReady();
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private request: Promise<boolean> | null = null;
  private pausedUntil = 0;
  /** Articles handed out this session: never downloaded again, even before their question shows. */
  private taken = new Set<string>();

  /** Loads the facts downloaded earlier; safe to call repeatedly. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      try {
        const info = await FileSystem.getInfoAsync(FILE);
        if (!info.exists) return;
        const saved = JSON.parse(await FileSystem.readAsStringAsync(FILE)) as { ready?: unknown };
        if (!saved.ready || typeof saved.ready !== 'object') return;
        Object.values(saved.ready as Record<string, unknown>).forEach((list) => {
          if (!Array.isArray(list)) return;
          list.forEach((f: { category?: unknown; title?: unknown; fact?: unknown } | null) => {
            const category = f?.category;
            if (isCategory(category) && typeof f?.title === 'string' && typeof f.fact === 'string') {
              this.ready[category].push({ category, title: f.title, fact: f.fact, origin: 'online' });
            }
          });
        });
      } catch {
        // Nothing usable saved: start empty.
      }
    })();
    return this.loading;
  }

  /**
   * A downloaded fact the player hasn't been asked about, downloading more first if none is
   * ready. Null when there is no connection or Wikipedia had nothing usable.
   */
  async take(filter: CategoryFilter): Promise<WikiFact | null> {
    await this.load();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const fact = this.pop(filter);
      if (fact) {
        void this.topUp(filter);
        return fact;
      }
      if (!(await this.download(filter, attempt))) return null;
    }
    return null;
  }

  /** Try downloading again right away (the player asked to retry, e.g. after reconnecting). */
  resumeDownloads(): void {
    this.pausedUntil = 0;
  }

  /** How many downloaded facts are ready for this topic. */
  readyCount(filter: CategoryFilter): number {
    const topics: Category[] = filter === 'All' ? [...CATEGORIES] : [filter];
    return topics.reduce(
      (n, c) => n + this.ready[c].filter((f) => !seenStore.isOnlineTitleUsed(f.title)).length,
      0,
    );
  }

  private pop(filter: CategoryFilter): WikiFact | null {
    const topics = filter === 'All' ? shuffle([...CATEGORIES]) : [filter];
    for (const topic of topics) {
      const list = this.ready[topic];
      for (let fact = list.shift(); fact; fact = list.shift()) {
        if (!seenStore.isOnlineTitleUsed(fact.title) && !this.taken.has(fact.title)) {
          this.taken.add(fact.title);
          this.save();
          return fact;
        }
      }
    }
    return null;
  }

  private async topUp(filter: CategoryFilter): Promise<void> {
    const topic = filter === 'All' ? this.emptiestTopic() : filter;
    if (this.ready[topic].length < READY_PER_TOPIC) await this.download(topic, 0);
  }

  private emptiestTopic(): Category {
    return shuffle([...CATEGORIES]).sort((a, b) => this.ready[a].length - this.ready[b].length)[0];
  }

  /** One search at a time; resolves false if it failed, so callers stop trying for a while. */
  private download(filter: CategoryFilter, attempt: number): Promise<boolean> {
    if (this.request) return this.request;
    if (Date.now() < this.pausedUntil) return Promise.resolve(false);
    const topic = filter === 'All' ? this.emptiestTopic() : filter;
    this.request = this.search(topic, attempt)
      .then(() => true)
      .catch((err) => {
        console.log(`[OnlineFacts] download failed, pausing: ${err instanceof Error ? err.message : err}`);
        this.pausedUntil = Date.now() + PAUSE_AFTER_FAILURE_MS;
        return false;
      })
      .finally(() => {
        this.request = null;
      });
    return this.request;
  }

  private async search(topic: Category, attempt: number): Promise<void> {
    const terms = SEARCH_TERMS[topic];
    const term = terms[Math.floor(Math.random() * terms.length)];
    // Later attempts search less deep: a rare term may have fewer results than a deep offset.
    const offset = Math.floor(Math.random() * (attempt === 0 ? MAX_SEARCH_OFFSET : 60));
    const url = `${API_URL}?${query({
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'search',
      gsrsearch: term.includes(' ') ? `"${term}"` : term,
      gsrnamespace: '0',
      gsrlimit: '20',
      gsroffset: String(offset),
      prop: 'extracts|pageviews|pageprops',
      exintro: '1',
      explaintext: '1',
      exlimit: '20',
      pvipdays: '30',
      ppprop: 'disambiguation',
    })}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const startedAt = Date.now();
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, 'Api-User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
      const data = (await response.json()) as { query?: { pages?: ApiPage[] } };
      const added = this.add(data.query?.pages ?? [], topic);
      console.log(
        `[OnlineFacts] "${term}" @${offset}: ${data.query?.pages?.length ?? 0} articles, ` +
          `${added} new facts (${this.ready[topic].length} ${topic} ready), ${Date.now() - startedAt}ms`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** Files usable articles under their topics; returns how many were added. */
  add(pages: ApiPage[], topic: Category): number {
    const known = new Set(CATEGORIES.flatMap((c) => this.ready[c].map((f) => f.title)));
    let added = 0;
    for (const page of pages) {
      const title = page.title?.trim();
      if (!title || page.missing || (page.pageprops && 'disambiguation' in page.pageprops)) continue;
      if (
        isBadTitle(title) ||
        known.has(title) ||
        this.taken.has(title) ||
        factBank.hasTitle(title) ||
        seenStore.isOnlineTitleUsed(title)
      ) {
        continue;
      }
      if (page.pageviews) {
        const views = Object.values(page.pageviews).reduce<number>((sum, v) => sum + (v ?? 0), 0);
        if (views < MIN_VIEWS_30_DAYS) continue;
      }
      const fact = factFromExtract(page.extract ?? '', title);
      if (!fact || isMature(title, fact)) continue;
      const category = classifyFact(title, fact, topic);
      if (!category || this.ready[category].length >= MAX_KEPT_PER_TOPIC) continue;
      this.ready[category].push({ category, title, fact, origin: 'online' });
      known.add(title);
      added += 1;
    }
    if (added > 0) this.save();
    return added;
  }

  private save(): void {
    const snapshot = JSON.stringify({ ready: this.ready });
    this.saving = this.saving
      .then(() => FileSystem.writeAsStringAsync(FILE, snapshot))
      .catch(() => undefined);
  }
}

export const onlineFacts = new OnlineFacts();

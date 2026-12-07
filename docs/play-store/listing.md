# Google Play store listing

Everything the wikitrivia store page and the Play Console's setup ask for, in one place. The
graphics next to this file are regenerated with `mobile/scripts/make_store_assets.py`.

## Main store listing

**App name** (max 30): `wikitrivia`

**Short description** (max 80):

> Offline trivia from real Wikipedia facts, with an AI that runs on your phone.

**Full description** (max 4,000):

> wikitrivia is a trivia game built on 18,251 real facts from Wikipedia, across 12 topics. It works offline: thousands of questions come with the app, and an AI model that runs on your phone writes new ones.
>
> Play your way
> • Rounds of 10 questions, from one topic or from all of them
> • History, Science, Geometry, Technology, Sports, Arts, Literature, Music, Movies, Television, Pop Culture and Food
> • An optional 20- or 30-second timer
> • Optional hints: a clue that points you toward the answer, and a 50:50 that takes away two wrong answers
> • Streaks, results after every round, and your progress in each topic
>
> Learn something every time
> After each answer you see the Wikipedia fact the question came from, so you learn the rest of the story.
>
> Never the same question twice
> 25,831 questions were written and checked ahead of time by a large AI model. Once you have played them, the AI model on your phone writes new ones, and when you are online it can also use fresh Wikipedia articles.
>
> Private
> No account, no ads, no tracking. Your scores and settings stay on your phone. The app only goes online to fetch new Wikipedia articles, and to send a question you report.
>
> Report a question
> Spotted something wrong or inappropriate? Tap the flag on any question to report it.
>
> The download is about 450 MB because the AI model is built in, so install it on Wi-Fi. The app needs about 1 GB of free space.
>
> Facts and questions come from Wikipedia articles by Wikipedia's contributors, licensed under CC BY-SA 4.0. wikitrivia is not affiliated with or endorsed by Wikipedia or the Wikimedia Foundation.

**Graphics**
- App icon: `icon-512.png` (512×512)
- Feature graphic: `feature-graphic.png` (1024×500)
- Phone screenshots, in order: `screenshot-1.png` … `screenshot-5.png` (1080×1920)

## Store settings

- **App or game:** Game. **Category:** Trivia. **Tags:** Trivia, Educational (Play has no Quiz tag).
- **Contact email:** the Google Play developer account's public developer email.
- **AI asset declaration:** don't label. The icon and feature graphic are drawn as code by
  `make_icons.py` and `make_store_assets.py`, not made with an image generator, and the
  screenshots show the real app.
- **Privacy policy:** https://github.com/azizgharbi/wiki-trivia-llm/blob/main/PRIVACY.md

## App content (policy declarations)

- **Ads:** no ads.
- **Sign-in details** (was "App access"): no part of the app is restricted.
- **Target audience:** 13–15, 16–17 and 18+ (not directed at children).
- **Content rating** (IARC questionnaire, category Game): a trivia game with no depicted violence,
  sexual content, swearing, drugs, gambling, purchases, user chat or location sharing. Facts can
  mention historical events such as wars, in text only. Facts about sexual topics, swearing (often
  in band and film titles) and hard drugs are left out (`fetch_wiki.MATURE_RE`, applied by
  `sync_facts.sh`), and the app screens downloaded articles and its model's questions the same way.
- **Data safety:**
  - Collected: *other user-generated content* (a question report's reason and optional comment),
    only when the player reports a question; optional; not processed ephemerally (kept in the
    form's responses); not linked to the player; used for app functionality.
  - Not shared with third parties (Google Forms is the developer's service provider).
  - Encrypted in transit (HTTPS). No account creation and no outside login; the optional
    data-deletion question is left unanswered.
  - No other data leaves the phone: no account, analytics, ads or location.
- **Government apps, financial features, health:** none.
- **Advertising ID:** not used (the manifest has no `AD_ID` permission).
- **Permissions:** `INTERNET` and `VIBRATE` only; the Expo template's storage and
  "draw over other apps" permissions are blocked in `app.json`.

## Release notes (internal testing, 1.8.0)

> First test release: rounds of 10 questions in 12 topics, an optional timer, hints, and reporting a question.

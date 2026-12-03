# Release reports (public site)

Public, no-login release reports for Making Noise, hosted on GitHub Pages:
https://reports.makingnoise.studio/<release-slug>/ (custom domain; also makingnoise-26.github.io/release-reports)

Each release has a folder `<slug>/` with `index.html` (page shell), `config.json` (release details,
Songstats IDs, benchmark), `raw/` (raw Songstats and Notion answers) and `data.json` (built).
Shared design: `assets/report.css`, `assets/report.js`, `assets/d3.min.js`. Benchmark histories
live in `benchmarks/<slug>.json`.

## Updating a report
1. Save each raw answer to `<slug>/raw/` as the exact JSON the tool returned (see the docstring of
   `scripts/build_data.py` for the file names and the calls).
2. Run `python3 scripts/build_data.py <slug>` and check its summary line.
3. Commit `<slug>/raw/*` and `<slug>/data.json` and push to `main`. Pages republishes in about a minute.

## Rules
- The site is public. Only partner-safe information: never fees, budgets, ad spend or private notes.
  Notion rows must come from queries filtered on `Partner-safe = __YES__`.
- Never invent or estimate numbers. Missing data stays missing.
- Keep `<meta name="robots" content="noindex, nofollow">` on every page.

## New release
Copy `walk-on-by/index.html` into a new folder, write its `config.json`, add the release to the root
`index.html`, then update as above.

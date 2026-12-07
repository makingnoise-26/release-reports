/* Renders a release report from ./data.json. No logins, no live calls: all figures are in data.json. */
(function () {
  const fmt = d3.format(',');
  const short = d3.format('.3~s');
  const big = (v) => (v == null ? '–' : v >= 1e6 ? short(v).replace('G', 'B') : fmt(v));
  const dayFmt = d3.utcFormat('%-d %b %Y');
  const fmtDate = (d) => (d ? dayFmt(new Date(String(d).slice(0, 10))) : '');
  const safeUrl = (u) => (u && /^https?:\/\//.test(u) ? u : null);
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  function link(text, url) {
    const u = safeUrl(url);
    if (!u) return document.createTextNode(text || '');
    const a = el('a', null, text || ''); a.href = u; a.target = '_blank'; a.rel = 'noopener'; return a;
  }

  function table(container, cols, rows, opts) {
    container.replaceChildren();
    opts = opts || {};
    if (!rows.length) { container.append(el('p', 'empty', opts.empty || 'Nothing yet.')); return; }
    const limit = opts.limit || rows.length;
    const wrap = el('div', 'table-wrap');
    const t = el('table');
    const thead = t.createTHead().insertRow();
    cols.forEach((c) => { const th = el('th', c.num ? 'num' : null, c.label); thead.append(th); });
    const tb = t.createTBody();
    const draw = (n) => {
      tb.replaceChildren();
      rows.slice(0, n).forEach((r) => {
        const tr = tb.insertRow();
        cols.forEach((c) => {
          const td = tr.insertCell();
          if (c.num) td.className = 'num'; else if (c.nowrap) td.className = 'nowrap';
          const v = c.value(r);
          if (v instanceof Node) td.append(v); else td.textContent = v == null ? '–' : v;
          if (c.cls) { const k = c.cls(r); if (k) td.classList.add(k); }
        });
      });
    };
    draw(limit);
    wrap.append(t);
    container.append(wrap);
    if (rows.length > limit) {
      const m = el('div', 'more');
      const b = el('button', null, `Show all ${rows.length}`);
      b.onclick = () => { draw(rows.length); m.remove(); };
      m.append(b);
      container.append(m);
    }
  }

  function lineChart(node, series, opts) {
    node.replaceChildren();
    const all = series.flatMap((s) => s.points);
    if (!all.length) { node.append(el('p', 'empty', opts.empty)); return; }
    const W = node.clientWidth || 640, H = 280, ml = 58, mr = 30, mt = 12, mb = 34;
    const xMax = opts.xMax != null ? opts.xMax : d3.max(all, (p) => p.x);
    const x = (opts.time ? d3.scaleUtc() : d3.scaleLinear()).domain(opts.time ? d3.extent(all, (p) => p.x) : [0, xMax]).range([ml, W - mr]);
    const y = d3.scaleLinear().domain([0, d3.max(all, (p) => p.y) || 1]).nice().range([H - mb, mt]);
    const svg = d3.select(node).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', opts.label);
    svg.append('g').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - ml - mr)).tickFormat(d3.format('~s')))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').style('stroke', 'var(--grid)'));
    svg.append('g').attr('transform', `translate(0,${H - mb})`)
      .call((opts.time ? d3.axisBottom(x).tickValues([...new Set(all.map((p) => +p.x))].sort((a, b) => a - b).filter((v, i, arr) => arr.length <= Math.floor(W / 80) || i % Math.ceil(arr.length / Math.floor(W / 80)) === 0).map((v) => new Date(v))) : d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 95)))).tickFormat(opts.xFormat))
      .call((g) => g.select('.domain').style('stroke', 'var(--line)')).call((g) => g.selectAll('line').remove());
    const line = d3.line().x((p) => x(p.x)).y((p) => y(p.y));
    svg.append('g').selectAll('path').data(series).join('path').attr('fill', 'none')
      .attr('stroke-width', (s) => s.width || 2).style('stroke', (s) => s.color).attr('d', (s) => line(s.points));
    const tip = d3.select(node).append('div').attr('class', 'tip').style('display', 'none');
    svg.append('g').selectAll('circle').data(series.flatMap((s) => s.points.map((p) => ({p, s})))).join('circle')
      .attr('cx', (d) => x(d.p.x)).attr('cy', (d) => y(d.p.y)).attr('r', 3.5).style('fill', (d) => d.s.color)
      .on('pointerenter', (ev, d) => {
        tip.style('display', 'block').text(opts.tip(d.s, d.p));
        const [px, py] = d3.pointer(ev, node);
        tip.style('left', Math.max(0, Math.min(px + 12, W - 230)) + 'px').style('top', Math.max(0, py - 42) + 'px');
      })
      .on('pointerleave', () => tip.style('display', 'none'));
    const lg = d3.select(node).append('div').attr('class', 'legend');
    series.forEach((s) => { const it = lg.append('span'); it.append('span').attr('class', 'sw').style('background', s.color); it.append('span').text(s.name); });
    if (opts.note) lg.append('span').text(opts.note);
  }

  function render(D) {
    const R = D.release, B = D.benchmark || {};
    document.title = `${R.artist} – ${R.title}: Release report`;
    setText('eyebrow', `${R.label} · Release report`);
    setText('title', `${R.artist} – ${R.title}`);
    setText('meta', R.meta);
    const art = $('#artwork');
    if (art && safeUrl(R.artwork)) { art.src = R.artwork; art.alt = `${R.artist} – ${R.title} artwork`; art.hidden = false; }
    const upd = D.updated_at ? d3.utcFormat('%-d %b %Y, %H:%M UTC')(new Date(D.updated_at)) : '–';
    setText('updated', `Last updated ${upd}${D.data_through ? ` · figures to ${fmtDate(D.data_through)}` : ''}. ${R.updates || ''}`);

    // Lead
    const H = D.headline || {};
    const lead = $('#lead');
    lead.replaceChildren();
    if (D.pace && D.pace.streams != null) {
      lead.append(el('b', null, fmt(D.pace.streams)), document.createTextNode(` Spotify streams after ${D.pace.day} days`));
      if (D.pace.vs_pct != null && B.title) {
        const s = el('span', D.pace.vs_pct >= 0 ? 'good' : 'bad', D.pace.vs_pct === 0 ? `level with ${B.title}` : `${Math.abs(D.pace.vs_pct)}% ${D.pace.vs_pct > 0 ? 'ahead of' : 'behind'} ${B.title}`);
        lead.append(document.createTextNode(', '), s, document.createTextNode(' at the same point.'));
      } else lead.append(document.createTextNode('.'));
    } else {
      const rd = new Date(R.release_date + 'T00:00:00Z');
      lead.textContent = Date.now() < rd.getTime()
        ? `Out on ${fmtDate(R.release_date)}. Figures start appearing a day or two after release.`
        : 'Out now. The first figures arrive a day or two after release.';
    }

    // Headline tiles
    setText('h-apple', big(H.apple_streams));
    if (H.apple_streams != null) setText('h-apple-sub', `From The Orchard, to w/e ${d3.utcFormat('%-d %b')(new Date(H.apple_streams_to + 'T00:00:00Z'))}`);
    setText('h-downloads', big(H.downloads));
    if (H.downloads != null) {
      const bs = (H.downloads_by_store || []).slice(0, 4).map((x) => `${x.store} ${fmt(x.value)}`).join(' · ');
      const dsrc = (H.downloads_sources && H.downloads_sources.length) ? H.downloads_sources.join(' and ') : 'The Orchard';
      setText('h-downloads-sub', `${bs ? bs + '. ' : ''}From ${dsrc}, to w/e ${d3.utcFormat('%-d %b')(new Date(H.downloads_to + 'T00:00:00Z'))}`);
    }
    setText('h-streams', big(H.spotify_streams));
    setText('h-pop', H.spotify_popularity == null ? '–' : H.spotify_popularity);
    const ssrc = $('#h-streams-src');
    if (ssrc) ssrc.textContent = (H.spotify_streams_source || 'Songstats').startsWith('The Orchard') ? 'From The Orchard until Songstats catches up. ' : '';
    setText('h-shazams', big(H.shazams));
    setText('h-radio', big(H.radio_plays));
    setText('h-stations', H.radio_stations == null ? '–' : fmt(H.radio_stations));
    setText('h-reach', big(H.playlist_reach));
    setText('h-pl-now', H.spotify_playlists_now == null ? '–' : fmt(H.spotify_playlists_now));
    setText('h-social', big(H.social_views));
    setText('h-dj', big(H.dj_support));

    // Pace chart
    setText('bench-note', B.title ? `${R.title} against ${B.title} (out ${fmtDate(B.release_date)}), by days since release. Cumulative totals.` : '');
    let metric = 'spotify_streams';
    const labels = {spotify_streams: 'Spotify streams', shazams: 'Shazams', radio_plays: 'radio plays'};
    const drawPace = () => {
      const rel = (D.pace_series && D.pace_series.release) || [];
      const ben = (D.pace_series && D.pace_series.benchmark) || [];
      const relPts = rel.filter((r) => r[metric] != null).map((r) => ({x: r.day, y: r[metric]}));
      const maxDay = Math.max(28, (relPts.length ? d3.max(relPts, (p) => p.x) : 0) + 7);
      const benPts = ben.filter((r) => r[metric] != null && r.day <= maxDay).map((r) => ({x: r.day, y: r[metric]}));
      const series = [];
      if (relPts.length) series.push({name: R.title, color: 'var(--accent)', width: 2.5, points: relPts});
      if (benPts.length) series.push({name: B.title, color: 'var(--accent2)', points: benPts});
      lineChart($('#pace-chart'), series, {
        xMax: maxDay, xFormat: (d) => 'Day ' + d, label: `Cumulative ${labels[metric]} by days since release`,
        tip: (s, p) => `${s.name}, day ${p.x}: ${fmt(p.y)} ${labels[metric]}`,
        empty: 'No figures yet.', note: relPts.length ? null : `${R.title} appears here once the first day of figures arrives.`
      });
    };
    document.querySelectorAll('#pace-controls .seg').forEach((b) => b.addEventListener('click', () => {
      metric = b.dataset.metric;
      document.querySelectorAll('#pace-controls .seg').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      drawPace();
    }));
    drawPace();

    // Platforms
    table($('#platforms'), [
      {label: 'Platform', value: (r) => r.platform},
      {label: 'On now', num: true, value: (r) => (r.now == null ? '–' : fmt(r.now))},
      {label: 'In total', num: true, value: (r) => (r.total == null ? '–' : fmt(r.total))},
      {label: 'Editorial', num: true, value: (r) => (r.editorial == null ? '–' : fmt(r.editorial))},
      {label: 'Reach now', num: true, value: (r) => (r.reach == null ? '–' : fmt(r.reach))},
      {label: 'Charts', num: true, value: (r) => (r.charts == null ? '–' : fmt(r.charts))}
    ], D.platforms || []);

    table($('#playlists'), [
      {label: 'Playlist', value: (r) => link(r.playlist, r.url)},
      {label: 'Platform', value: (r) => r.platform},
      {label: 'Curator', value: (r) => r.curator},
      {label: 'Type', value: (r) => r.type},
      {label: 'Followers', num: true, value: (r) => (r.followers == null ? '–' : fmt(r.followers))},
      {label: 'Best position', num: true, value: (r) => (r.top == null ? '–' : '#' + r.top)},
      {label: 'Added', nowrap: true, value: (r) => fmtDate(r.added)},
      {label: 'Status', value: (r) => { const p = el('span', 'pill' + (r.removed ? '' : ' live'), r.removed ? 'Removed ' + fmtDate(r.removed) : (r.position != null ? 'Live at #' + r.position : 'Live')); return p; }}
    ], D.playlists || [], {limit: 15, empty: 'No playlist adds yet.'});

    // Radio
    const radio = D.radio || {};
    const hlBox = $('#radio-highlights');
    if (hlBox) {
      const hl = radio.highlights || [];
      $('#radio-highlights-card').style.display = hl.length ? '' : 'none';
      hlBox.replaceChildren();
      hl.forEach((h) => {
        const item = el('div', 'hl');
        const head = el('p', 'hl-head');
        head.append(el('b', null, `${h.dj}${h.station ? ' / ' + h.station : ''}`));
        if (h.feature) head.append(document.createTextNode(' '), el('span', 'pill live', h.feature));
        head.append(el('span', 'hl-date', fmtDate(h.date)));
        item.append(head);
        if (h.quote) item.append(el('blockquote', 'hl-quote', `“${h.quote}”`));
        if (safeUrl(h.url)) {
          const p = el('p', 'hl-link');
          p.append(link('Listen back', h.url));
          if (h.listen_from) p.append(document.createTextNode(` from ${h.listen_from}`));
          item.append(p);
        }
        hlBox.append(item);
      });
    }
    table($('#stations'), [
      {label: 'Station', value: (r) => link(r.station, r.url)},
      {label: 'Where', value: (r) => (r.city ? `${r.city}, ${r.country}` : r.country)},
      {label: 'Type', value: (r) => r.type},
      {label: 'Plays', num: true, value: (r) => (r.plays == null ? '–' : fmt(r.plays))},
      {label: 'First play', nowrap: true, value: (r) => fmtDate(r.first)},
      {label: 'Latest play', nowrap: true, value: (r) => fmtDate(r.last)}
    ], radio.stations || [], {limit: 12, empty: 'No radio plays detected yet.'});
    table($('#countries'), [
      {label: 'Country', value: (r) => r.country},
      {label: 'Stations', num: true, value: (r) => fmt(r.stations)},
      {label: 'Plays', num: true, value: (r) => fmt(r.plays)}
    ], radio.countries || [], {empty: 'No radio plays detected yet.'});

    // Social
    const S = D.social || {};
    const pair = (v, n, word) => `From ${n == null ? '–' : fmt(n)} ${word}`;
    setText('s-tiktok', big(S.tiktok_views)); setText('s-tiktok-n', pair(S.tiktok_views, S.tiktok_videos, 'videos'));
    setText('s-ig', big(S.instagram_views)); setText('s-ig-n', pair(S.instagram_views, S.instagram_videos, 'videos'));
    setText('s-shorts', big(S.shorts_views)); setText('s-shorts-n', pair(S.shorts_views, S.shorts, 'Shorts'));
    setText('s-yt', big(S.youtube_views)); setText('s-yt-n', pair(S.youtube_views, S.youtube_videos, 'videos'));
    table($('#posts'), [
      {label: 'Posted by', value: (r) => link(r.by || r.platform, r.url)},
      {label: 'Platform', value: (r) => r.platform},
      {label: 'Followers', num: true, value: (r) => (r.followers == null ? '–' : fmt(r.followers))},
      {label: 'Views', num: true, value: (r) => (r.views == null ? '–' : fmt(r.views))},
      {label: 'Views per follower', num: true, value: (r) => (r.per_follower == null ? '–' : r.per_follower + 'x'), cls: (r) => (r.per_follower >= 5 ? 'good' : null)},
      {label: 'Posted', nowrap: true, value: (r) => fmtDate(r.posted)}
    ], D.posts || [], {limit: 10, empty: 'No posts using the track yet.'});

    // DJ
    table($('#dj'), [
      {label: 'DJ', value: (r) => r.dj},
      {label: 'Set or chart', value: (r) => link(r.name, r.url)},
      {label: 'Where', value: (r) => r.where},
      {label: 'Detail', value: (r) => r.detail},
      {label: 'Date', nowrap: true, value: (r) => fmtDate(r.date)}
    ], D.dj || [], {limit: 12, empty: 'No DJ sets or DJ charts detected yet.'});

    // Club promo feedback (Inflyte)
    const P = D.promo;
    const promoSec = $('#promo');
    if (promoSec) {
      if (!P) promoSec.style.display = 'none';
      else {
        const Sm = P.summary || {};
        setText('promo-note', `${P.track ? P.track + ', s' : 'S'}ent to DJs and radio by ${P.source || 'the promo team'}. Figures as of ${fmtDate(P.captured_at)}.`);
        setText('p-opened', Sm.opened == null ? '–' : fmt(Sm.opened));
        setText('p-plays', Sm.plays == null ? '–' : fmt(Sm.plays));
        setText('p-downloads', Sm.downloads == null ? '–' : fmt(Sm.downloads));
        setText('p-avg', Sm.avg_rating == null ? '–' : d3.format('.1f')(Sm.avg_rating) + ' / 5');
        setText('p-ratings', Sm.ratings == null ? '' : `From ${fmt(Sm.ratings)} ratings`);
        const dist = $('#promo-dist'); dist.replaceChildren();
        const rc = Sm.rating_counts || {};
        const maxC = d3.max(Object.values(rc)) || 1;
        [5, 4, 3, 2, 1].forEach((k) => {
          const c = rc[k] || 0;
          const row = el('div', 'bar-row');
          row.append(el('span', 'bar-label', '★'.repeat(k)));
          const track = el('span', 'bar-track'); const fill = el('span', 'bar-fill'); fill.style.width = (c / maxC * 100) + '%'; track.append(fill);
          row.append(track, el('span', 'bar-count', fmt(c)));
          dist.append(row);
        });
        table($('#promo-detail'), [
          {label: 'Reviewer', value: (r) => r.reviewer},
          {label: 'Rating', nowrap: true, value: (r) => (r.rating == null ? '–' : '★'.repeat(r.rating) + '☆'.repeat(Math.max(0, 5 - r.rating)))},
          {label: 'Comments', value: (r) => r.comment},
          {label: 'Favourite', nowrap: true, value: (r) => r.favourite},
          {label: 'Plays', num: true, value: (r) => (r.plays == null ? '–' : fmt(r.plays))},
          {label: 'Downloads', num: true, value: (r) => (r.downloads == null ? '–' : fmt(r.downloads))},
          {label: 'Pre-saves', num: true, value: (r) => (r.pre_saves == null ? '–' : fmt(r.pre_saves))}
        ], P.detail || [], {limit: 15, empty: 'No feedback yet.'});
      }
    }

    // Weekly
    const weekly = D.weekly || [];
    const wMap = new Map();
    weekly.filter((r) => r.metric === 'Streams' && r.value != null).forEach((r) => {
      const k = r.platform + '|' + r.week; const v = Number(r.value);
      if (!wMap.has(k) || v > Number(wMap.get(k).value)) wMap.set(k, r);
    });
    const wStreams = [...wMap.values()];
    const plats = [...new Set(wStreams.map((r) => r.platform))];
    const colors = ['var(--accent)', 'var(--ok)', 'var(--accent2)', '#5b7bd5', '#b072c9'];
    lineChart($('#weekly-chart'), plats.map((p, i) => ({name: p, color: colors[i % colors.length], points: wStreams.filter((r) => r.platform === p).map((r) => ({x: new Date(r.week + 'T00:00:00Z'), y: Number(r.value)})).sort((a, b) => a.x - b.x)})), {
      time: true, xFormat: d3.utcFormat('%-d %b'), label: 'Weekly streams by platform',
      tip: (s, p) => `${s.name}, week to ${d3.utcFormat('%-d %b')(p.x)}: ${fmt(p.y)} streams`,
      empty: 'Weekly streams appear here from the first week after release.'
    });
    table($('#weekly-table'), [
      {label: 'Week ending', nowrap: true, value: (r) => fmtDate(r.week)},
      {label: 'Metric', value: (r) => r.metric},
      {label: 'Platform', value: (r) => r.platform},
      {label: 'Value', num: true, value: (r) => (r.value == null ? '–' : fmt(r.value))},
      {label: 'Source', value: (r) => r.source}
    ], weekly.slice().sort((a, b) => String(b.week).localeCompare(String(a.week))), {limit: 12, empty: 'Weekly figures appear here from the first week after release.'});

    // Campaign log
    table($('#log'), [
      {label: 'Date', nowrap: true, value: (r) => (r.date ? fmtDate(r.date) : 'TBC')},
      {label: 'What happened', value: (r) => link(r.item, r.link)},
      {label: 'Type', value: (r) => r.type},
      {label: 'Who', value: (r) => r.who},
      {label: 'Detail', value: (r) => r.detail},
      {label: 'Status', value: (r) => el('span', 'pill' + (r.status === 'Done' ? ' live' : ''), r.status || '')}
    ], D.activity || [], {limit: 15, empty: 'Nothing logged yet.'});

    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => render(D), 200); }, {once: true});
  }

  fetch('data.json', {cache: 'no-store'}).then((r) => r.json()).then(render).catch(() => {
    const l = $('#lead'); if (l) l.textContent = 'The report could not load. Please refresh the page.';
  });
})();

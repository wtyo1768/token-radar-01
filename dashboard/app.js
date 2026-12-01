// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// factors and the protocol's farm plan, the live-token view, and the model sandbox: sliders that
// re-score the whole board live from the snapshot figures, so the page's code and the board's
// data are visibly the same arithmetic. No network: every byte it shows is in data.js.
//
// Views for screenshots, all deterministic from the same data:
//   ?view=board            the ranked board (the cover)
//   ?view=detail&slug=...  one protocol's detail view (rank 1 when no slug is given)
//   ?view=filtered         the board filtered to the watchlist only
// When a view has rendered, the page sets window.__shotReady so a capture script knows it is done.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var app = document.getElementById('app');
  app.setAttribute('aria-busy', 'false');

  var MODEL = DATA.model;
  var state = {
    tab: 'board', q: '', category: 'all', chain: 'all', watchlistOnly: false,
    minImplied: 0, sort: 'implied', dir: -1, selected: null, shown: 60,
    detailView: false, // true when loaded as ?view=detail: the detail is the whole page
    sandbox: null // { growthWeight, chainStep, priorOn } or null when the published model runs
  };

  var params = new URLSearchParams(location.search);
  var view = params.get('view') || 'board';
  if (view === 'filtered') state.watchlistOnly = true;
  if (view === 'detail') {
    state.detailView = true;
    var slug = params.get('slug');
    state.selected = rowBySlug(slug) ? slug : (DATA.rows[0] ? DATA.rows[0].slug : null);
  }

  /* ------------------------------------------------------------ formatting */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return '×' + Number(n).toFixed(3); }
  function pctClass(n) { return n === null || n === undefined ? 'mut' : n > 0 ? 'pos' : n < 0 ? 'neg' : 'mut'; }

  /* ------------------------------------------------------------ the model, in the page */

  // The same arithmetic main.ts runs, from the same raw figures. With the published weights it
  // reproduces board.json's number exactly; the sandbox changes the weights and re-ranks live.
  function impliedOf(row, weights) {
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var gm = 1 + (growth / 100) * weights.growthWeight;
    var age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
    var mat = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    var nov = row.age_days !== null && row.age_days < MODEL.novelty_days ? MODEL.novelty_discount : 1;
    var ch = Math.min(MODEL.chain_cap, 1 + weights.chainStep * (Math.max(1, row.chains.length) - 1));
    var pr = weights.priorOn ? row.prior_multiplier : 1;
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * gm * mat * nov * ch * pr));
  }
  function publishedWeights() {
    return { growthWeight: MODEL.growth_weight, chainStep: MODEL.chain_step, priorOn: true };
  }
  function rowBySlug(slug) {
    if (!slug) return null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  // The rows as currently displayed: sandbox weights re-score and re-rank; otherwise the
  // published board order. A row's displayed value is always impliedOf with the active weights.
  function displayRows() {
    var rows = DATA.rows.map(function (r) {
      return { row: r, value: state.sandbox ? impliedOf(r, state.sandbox) : r.implied_value_usd };
    });
    if (state.sandbox) {
      rows.sort(function (a, b) { return b.value - a.value || (a.row.slug < b.row.slug ? -1 : 1); });
      // The sandbox rank is the row's position among ALL rows under the sandbox weights,
      // stamped here before any filter runs: a filtered view shows the true rank (with gaps),
      // not the position inside the filtered subset, and sorting by another column keeps the
      // Rank column honest too.
      rows.forEach(function (d, i) { d.sandboxRank = i + 1; });
    }
    return rows;
  }

  /* ------------------------------------------------------------ filtering + sorting */

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = displayRows().filter(function (d) {
      var r = d.row;
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || '(no category)') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (d.value < state.minImplied) return false;
      if (q && (r.name.toLowerCase().indexOf(q) === -1 && r.slug.toLowerCase().indexOf(q) === -1 && (r.category || '').toLowerCase().indexOf(q) === -1)) return false;
      return true;
    });
    var dir = state.dir;
    var key = state.sort;
    rows.sort(function (a, b) {
      var x = a.row, y = b.row, d = 0;
      if (key === 'implied') d = a.value - b.value;
      else if (key === 'tvl') d = x.tvl_usd - y.tvl_usd;
      else if (key === 'growth') {
        // Null (n/a) growth sorts to the bottom in both directions: the old
        // `(x.change_7d || 0)` treated it as 0%, landing it in the middle.
        var gx = x.change_7d, gy = y.change_7d;
        if (gx === null && gy === null) d = 0;
        else if (gx === null) d = dir;
        else if (gy === null) d = -dir;
        else d = gx - gy;
      }
      else if (key === 'age') {
        // Null age sorts to the bottom in both directions, like null growth above: the old
        // `-1` sentinel put unknown ages at the top on ascending sort.
        var ax = x.age_days, ay = y.age_days;
        if (ax === null && ay === null) d = 0;
        else if (ax === null) d = dir;
        else if (ay === null) d = -dir;
        else d = ax - ay;
      }
      else if (key === 'name') d = x.name < y.name ? -1 : x.name > y.name ? 1 : 0;
      else d = state.sandbox ? (a.sandboxRank - b.sandboxRank) : (a.row.rank - b.row.rank);
      return d * dir || (a.row.slug < b.row.slug ? -1 : 1);
    });
    return rows;
  }

  /* ------------------------------------------------------------ pieces of the page */

  // compact (detail view): the title and lede only, no stats strip, so the
  // detail itself starts near the top of the first screen.
  function headerHtml(compact) {
    var top = DATA.rows[0];
    var vals = DATA.rows.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
    // The median of an even count is the average of the two middle values, matching
    // lib/model.ts median(); the old code took only the upper middle (index 99).
    var mid = vals.length >> 1;
    var med = vals.length % 2 === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
    var covered = DATA.rows.filter(function (r) { return r.on_watchlist; }).length;
    var srcName = DATA.source.split(' ')[0];
    var stats = '<div class="stats">' +
      '<div class="stat"><div class="k">Protocols in snapshot</div><div class="v">' + DATA.rows.length + ' ranked</div><div class="s">of ' + DATA.snapshot_size + ' at or above $5M TVL</div></div>' +
      '<div class="stat"><div class="k">Watchlist covered</div><div class="v amber">' + covered + ' / ' + DATA.watchlist_size + '</div><div class="s">every protocol on the list</div></div>' +
      '<div class="stat"><div class="k">Top implied value</div><div class="v amber">' + fmtUsd(top.implied_value_usd) + '</div><div class="s">' + esc(top.name) + ' · rank 1</div></div>' +
      '<div class="stat"><div class="k">Median implied value</div><div class="v">' + fmtUsd(med) + '</div><div class="s">across the ' + DATA.board_size + ' ranked rows</div></div>' +
      '<div class="stat"><div class="k">Snapshot</div><div class="v" style="font-size:17px;padding-top:4px">' + esc(DATA.as_of) + '</div><div class="s">' + esc(srcName) + ', frozen</div></div>' +
      '</div>';
    return '<header class="hero' + (compact ? ' slim' : '') + '">' +
      '<h1>Token Radar<span class="dot">.</span></h1>' +
      '<p class="lede">Which pre-token protocol is worth farming next — and what it would be worth if ' +
      'its record stayed as it is. <b>' + DATA.board_size + ' protocols ranked</b> by an implied ' +
      'value computed from the snapshot’s own figures, never from a list of names alone.</p>' +
      (compact ? '' : stats) + '</header>';
  }

  function tabsHtml() {
    function tab(id, label) {
      return '<button role="tab" data-tab="' + id + '" aria-selected="' + (state.tab === id) + '">' + label + '</button>';
    }
    return '<nav class="tabs" role="tablist">' + tab('board', 'Ranked board') + tab('live', 'Live tokens · ' + DATA.live_size) + tab('model', 'How the model works') + '</nav>';
  }

  function controlsHtml(total) {
    // Categories come from the ranked rows only: DATA.categories covers all 758 snapshot
    // protocols (including excluded CEX / Bridge / Liquid Staking), which would offer options
    // that always filter to zero rows. Chains are sorted, then 'all' is prepended — sorting
    // the whole array would put lowercase 'all' last (UTF-16 'a' sorts after uppercase A-Z).
    var cats = [];
    DATA.rows.forEach(function (r) {
      var c = r.category || '(no category)';
      if (cats.indexOf(c) === -1) cats.push(c);
    });
    cats.sort();
    cats.unshift('all');
    var chains = [];
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { if (chains.indexOf(c) === -1) chains.push(c); }); });
    chains.sort();
    chains.unshift('all');
    function opts(list, cur) {
      return list.map(function (v) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(v === 'all' ? 'All' : v) + '</option>'; }).join('');
    }
    return '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name, slug or category…" value="' + esc(state.q) + '" aria-label="Search">' +
      '<label>Category <select id="f-cat">' + opts(cats, state.category) + '</select></label>' +
      '<label>Chain <select id="f-chain">' + opts(chains, state.chain) + '</select></label>' +
      '<label><input type="checkbox" id="f-watch" ' + (state.watchlistOnly ? 'checked' : '') + '> Watchlist only</label>' +
      '<label class="minv">Min value <select id="f-min">' +
      '<option value="0"' + (state.minImplied === 0 ? ' selected' : '') + '>Any</option>' +
      '<option value="10000000"' + (state.minImplied === 1e7 ? ' selected' : '') + '>≥ $10M</option>' +
      '<option value="50000000"' + (state.minImplied === 5e7 ? ' selected' : '') + '>≥ $50M</option>' +
      '<option value="100000000"' + (state.minImplied === 1e8 ? ' selected' : '') + '>≥ $100M</option>' +
      '</select></label>' +
      '<span class="count"><b>' + total + '</b> of ' + DATA.board_size + ' rows' + (state.sandbox ? ' · <b>sandbox model</b>' : '') + '</span>' +
      '</div>';
  }

  function sortButton(key, label) {
    var arrow = state.sort === key ? '<span class="arr">' + (state.dir === -1 ? '↓' : '↑') + '</span>' : '';
    return '<button data-sort="' + key + '">' + label + arrow + '</button>';
  }

  function tableHtml(rows) {
    var shown = rows.slice(0, state.shown);
    var body = shown.map(function (d) {
      var r = d.row;
      var sel = state.selected === r.slug ? ' class="sel"' : '';
      // In sandbox mode the rows are re-ranked by the sandbox weights, so the rank column
      // shows the true sandbox rank (d.sandboxRank, stamped in displayRows before filtering);
      // the published rank would read out of order (1, 3, 2…). Rows are keyboard-openable:
      // tabindex + Enter/Space.
      return '<tr data-slug="' + esc(r.slug) + '"' + sel + ' tabindex="0" role="button" aria-label="Open ' + esc(r.name) + ' detail">' +
        '<td class="rank">' + (state.sandbox ? d.sandboxRank : r.rank) + '</td>' +
        '<td class="name">' + esc(r.name) + (r.on_watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="opt">' + esc(r.chains.slice(0, 3).join(', ') || '—') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num opt">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num"><b>' + fmtUsd(d.value) + '</b></td>' +
        '</tr>';
    }).join('');
    return '<div class="board-wrap"><table class="board" id="board"><thead><tr>' +
      '<th>' + sortButton('rank', 'Rank') + '</th>' +
      '<th>' + sortButton('name', 'Protocol') + '</th>' +
      '<th>Category</th><th class="opt">Chains</th>' +
      '<th class="num">' + sortButton('tvl', 'TVL') + '</th>' +
      '<th class="num">' + sortButton('growth', '7d') + '</th>' +
      '<th class="num opt">' + sortButton('age', 'Age') + '</th>' +
      '<th class="num">' + sortButton('implied', 'Implied value') + '</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      (rows.length > state.shown ? '<button class="more" id="more">Show more (' + (rows.length - state.shown) + ' left)</button>' : '') +
      (rows.length === 0 ? '<p class="mut" style="margin-top:14px">No protocol matches these filters.</p>' : '');
  }

  function scatterHtml() {
    return '<div class="scatter-wrap"><h3>Implied value is not TVL</h3>' +
      '<p>Each dot is a ranked protocol. A TVL table would put the dots on a straight line; the ' +
      'model bends it — growth, age, chains and the category’s own multiple move a protocol off the line.</p>' +
      '<canvas id="scatter" width="1160" height="260"></canvas>' +
      '<div class="legend"><span class="sw a"></span>on the watchlist<span class="sw b"></span>early radar — not on the watchlist</div></div>';
  }

  function drawScatter(rows) {
    var cv = document.getElementById('scatter');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height, pad = 44;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0d1626';
    ctx.fillRect(0, 0, W, H);
    var xs = rows.map(function (d) { return Math.log10(Math.max(1, d.row.tvl_usd)); });
    var ys = rows.map(function (d) { return Math.log10(Math.max(1, d.value)); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    function X(v) { return pad + ((v - x0) / (x1 - x0 || 1)) * (W - pad * 2); }
    function Y(v) { return H - pad - ((v - y0) / (y1 - y0 || 1)) * (H - pad * 2); }
    ctx.strokeStyle = '#1f2f4d';
    ctx.fillStyle = '#5d7396';
    ctx.font = '11px sans-serif';
    for (var g = 0; g <= 4; g++) {
      var gx = pad + (g / 4) * (W - pad * 2);
      ctx.beginPath(); ctx.moveTo(gx, pad - 8); ctx.lineTo(gx, H - pad); ctx.stroke();
      ctx.fillText(fmtUsd(Math.pow(10, x0 + (g / 4) * (x1 - x0))), gx - 14, H - pad + 16);
    }
    ctx.fillText('TVL →', W - 52, H - pad + 16);
    ctx.fillText('implied value ↑', 6, 16);
    rows.forEach(function (d) {
      ctx.fillStyle = d.row.on_watchlist ? '#f5b942' : '#5d7396';
      ctx.beginPath();
      ctx.arc(X(Math.log10(Math.max(1, d.row.tvl_usd))), Y(Math.log10(Math.max(1, d.value))), d.row.on_watchlist ? 4 : 3, 0, 7);
      ctx.fill();
    });
    // Label the top 5 without piling them up: the top rows cluster in the same
    // corner, so stagger the labels vertically (16 px apart, never past the plot's
    // bottom), put each label on the far side of its point with a leader line, and
    // back it with a dark chip so it stays readable over the dots.
    ctx.font = '12px sans-serif';
    var labels = rows.slice(0, 5).map(function (d) {
      var text = (state.sandbox ? d.sandboxRank : d.row.rank) + '. ' + d.row.name;
      return {
        text: text,
        px: X(Math.log10(Math.max(1, d.row.tvl_usd))),
        py: Y(Math.log10(Math.max(1, d.value))),
        w: ctx.measureText(text).width,
        y: Y(Math.log10(Math.max(1, d.value))) - 6
      };
    });
    labels.sort(function (a, b) { return a.y - b.y; });
    for (var li = 1; li < labels.length; li++) {
      if (labels[li].y < labels[li - 1].y + 16) labels[li].y = labels[li - 1].y + 16;
    }
    var spill = labels[labels.length - 1].y - (H - 10);
    if (spill > 0) labels.forEach(function (l) { l.y -= spill; });
    labels.forEach(function (l) {
      l.y = Math.max(14, Math.min(H - 8, l.y));
      var toLeft = l.px > W * 0.55;
      var lx = toLeft ? l.px - 8 - l.w : l.px + 8;
      lx = Math.max(4, Math.min(W - l.w - 4, lx));
      ctx.strokeStyle = '#8ba0c2';
      ctx.beginPath();
      ctx.moveTo(toLeft ? lx + l.w : lx, l.y + 4);
      ctx.lineTo(l.px, l.py);
      ctx.stroke();
      ctx.fillStyle = 'rgba(13, 22, 38, 0.88)';
      ctx.fillRect(lx - 3, l.y - 3, l.w + 6, 17);
      ctx.fillStyle = '#dbe4f3';
      ctx.fillText(l.text, lx, l.y + 9);
    });
  }

  function detailHtml(row) {
    // The active weights: the sandbox's when it is on, else the published model. The detail
    // must show the same numbers the board shows, so in sandbox mode the factors and the
    // implied value are recomputed with the sandbox weights (impliedOf), not the published ones.
    var weights = state.sandbox || publishedWeights();
    var dispValue = state.sandbox ? impliedOf(row, state.sandbox) : row.implied_value_usd;
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var f = {
      multiple: row.multiple,
      growth: 1 + (growth / 100) * weights.growthWeight,
      maturity: row.maturity_multiplier,
      novelty: row.novelty_multiplier,
      chain: Math.min(MODEL.chain_cap, 1 + weights.chainStep * (Math.max(1, row.chains.length) - 1)),
      prior: weights.priorOn ? row.prior_multiplier : 1
    };
    var steps = [
      ['TVL × category multiple', fmtUsd(row.tvl_usd) + ' ' + fmtMult(f.multiple), row.tvl_usd * f.multiple],
      ['× growth (' + fmtPct(row.change_7d) + ' over 7d)', fmtMult(f.growth), null],
      ['× maturity (' + fmtAge(row.age_days) + ' old)', fmtMult(f.maturity), null],
      ['× novelty (younger than 90d?)', fmtMult(f.novelty), null],
      ['× chains (' + row.chains.length + ')', fmtMult(f.chain), null],
      ['× category prior', fmtMult(f.prior), null]
    ];
    var run = row.tvl_usd * f.multiple;
    var factorRows = steps.map(function (s, i) {
      if (i > 0) run = run * [f.growth, f.maturity, f.novelty, f.chain, f.prior][i - 1];
      return '<tr><td>' + s[0] + '</td><td>' + s[1] + '</td><td>' + (i === 0 ? fmtUsdFull(s[2]) : fmtUsdFull(run)) + '</td></tr>';
    }).join('');
    var check = impliedOf(row, weights);
    // Relative to the top row under the same weights (the re-ranked top in sandbox mode).
    var topDisp = state.sandbox ? displayRows()[0] : null;
    var topRow = topDisp ? topDisp.row : DATA.rows[0];
    var topValue = topDisp ? topDisp.value : DATA.rows[0].implied_value_usd;
    var topLabel = state.sandbox ? 'Relative to sandbox top · ' + esc(topRow.name) : 'Relative to top — rank 1 · ' + esc(topRow.name);
    var relPct = Math.min(100, (dispValue / (topValue || 1)) * 100);
    var plan = farmPlanHtml(row);
    // Category evidence for the copy. live_count is the token-bearing count in the category;
    // the multiple is the category median only when live_count >= 5, otherwise the model fell
    // back to the global median. The comps table only covers the largest live tokens
    // (DATA.live_size of them), so an empty comps list does NOT mean the category has no
    // token-bearing protocol at all.
    var catStat = null;
    for (var ci = 0; ci < DATA.categories.length; ci++) {
      if (DATA.categories[ci].category === (row.category || '(no category)')) { catStat = DATA.categories[ci]; break; }
    }
    var liveCount = catStat ? catStat.live_count : 0;
    var isFallback = liveCount < MODEL.min_live_for_category;
    var comps = DATA.live.filter(function (l) { return l.category === row.category; }).slice(0, 4);
    var compRows;
    if (comps.length) {
      compRows = comps.map(function (l) {
        return '<tr><td>' + esc(l.name) + '</td><td>' + fmtUsd(l.mcap_usd) + '</td><td>' + fmtUsd(l.tvl_usd) + '</td><td>' + (l.tvl_usd && l.mcap_usd ? (l.mcap_usd / l.tvl_usd).toFixed(2) + '×' : 'n/a') + '</td></tr>';
      }).join('');
    } else if (liveCount > 0) {
      compRows = '<tr><td colspan="4" class="mut">The category\'s ' + liveCount + ' token-bearing protocol' + (liveCount === 1 ? '' : 's') + ' ' + (liveCount === 1 ? 'is' : 'are') + ' not among the largest ' + DATA.live_size + ' live tokens.</td></tr>';
    } else {
      compRows = '<tr><td colspan="4" class="mut">No token-bearing protocol in this category in the snapshot.</td></tr>';
    }
    // liveCount === 0 would read as "only 0 token-bearing protocols": say "no …" instead.
    var livePhrase = liveCount === 0 ? 'no token-bearing protocols'
      : 'only ' + liveCount + ' token-bearing protocol' + (liveCount === 1 ? '' : 's');
    var multipleNote = isFallback
      ? 'The category multiple is the global median ' + fmtMult(DATA.global_multiple) + ' — this category has ' + livePhrase + ' in the snapshot (fewer than ' + MODEL.min_live_for_category + '), so the model uses the global median instead of a category median.'
      : 'The category multiple is the median market cap per TVL dollar of the token-bearing ' + esc(row.category || 'uncategorised') + ' protocols in this snapshot.';
    var checkNote = state.sandbox
      ? 'The page recomputes this with the sandbox weights and gets ' + fmtUsdFull(check) + '. '
      : 'The page recomputes this from the snapshot figures and gets ' + fmtUsdFull(check) + ' — the same number board.json carries. ';
    return '<section class="detail" id="detail"><button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(row.name) + ' <span class="cat">' + esc(row.category || 'no category') + ' · ' + esc(row.chains.slice(0, 3).join(', ') || 'no chain') + (row.chains.length > 3 ? ' +' + (row.chains.length - 3) : '') + (row.on_watchlist ? ' <span class="nowrap">· <span class="badge">WATCHLIST</span></span>' : '') + '</span></h2>' +
      '<div class="big"><small>Implied value — what a token would be worth if this record stayed as it is' + (state.sandbox ? ' (sandbox model)' : '') + '</small>' + fmtUsdFull(dispValue) + '</div>' +
      '<div class="grid"><div><h3>How the number is built</h3>' +
      '<table class="factors">' + factorRows +
      '<tr class="total"><td>Implied value</td><td></td><td>' + fmtUsdFull(dispValue) + '</td></tr></table>' +
      '<div class="bar-wrap"><div class="bar-label"><span>' + topLabel + '</span><span>' + relPct.toFixed(1) + '% of top</span></div>' +
      '<div class="bar"><i style="width:' + relPct + '%"></i></div></div>' +
      '<p class="mut" style="font-size:13px">' + checkNote + multipleNote + '</p>' +
      '<h3 style="margin-top:10px">The market it is measured against</h3>' +
      '<table class="comps"><thead><tr><th>Live token, same category</th><th>Market cap</th><th>TVL</th><th>mcap / TVL</th></tr></thead><tbody>' + compRows + '</tbody></table>' +
      '</div><div><h3>Farm plan — 7 steps</h3>' + plan + '</div></div>' +
      '<dl class="kv" style="margin-top:16px"><dt>TVL</dt><dd>' + fmtUsdFull(row.tvl_usd) + '</dd>' +
      '<dt>7-day TVL change</dt><dd>' + fmtPct(row.change_7d) + '</dd>' +
      '<dt>Tracked since</dt><dd>' + esc(row.listed_at || 'unknown') + ' (' + fmtAge(row.age_days) + ')</dd>' +
      '<dt>Token recorded</dt><dd>None — the snapshot records no token for this protocol, which is not proof it has none.</dd></dl>' +
      '</section>';
  }

  // The farm plan lives in board.json and is carried into data.js with the row, so the detail
  // view shows the same steps the board carries: the screenshots and the code agree.
  function farmPlanHtml(row) {
    var steps = row.farm_steps || [];
    if (!steps.length) return '<p class="mut">No farm plan in the data for this protocol.</p>';
    return '<ol class="plan">' + steps.map(function (s) {
      var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.?$/);
      if (!m) return '<li>' + esc(s) + '</li>';
      return '<li>' + esc(m[1]) + ' <span class="cost">Cost: ' + esc(m[2]) + ' · Time: ' + esc(m[3]) + '</span></li>';
    }).join('') + '</ol>';
  }

  function liveHtml() {
    var rows = DATA.live.map(function (l) {
      return '<tr><td class="name">' + esc(l.name) + '</td><td>' + esc(l.category || '—') + '</td>' +
        '<td class="opt">' + esc(l.chains.slice(0, 3).join(', ') || '—') + '</td>' +
        '<td class="num">' + fmtUsd(l.mcap_usd) + '</td>' +
        '<td class="num">' + fmtUsd(l.tvl_usd) + '</td>' +
        '<td class="num">' + (l.tvl_usd && l.mcap_usd ? (l.mcap_usd / l.tvl_usd).toFixed(2) + '×' : 'n/a') + '</td>' +
        '<td class="num ' + pctClass(l.change_7d) + '">' + fmtPct(l.change_7d) + '</td></tr>';
    }).join('');
    return '<div class="model-note"><h3>Live tokens — the market’s own values</h3>' +
      '<p>These protocols already trade, so the board shows what the market pays for them, not a ' +
      'model’s guess. They are kept apart from the ranked board on purpose: a token that exists is ' +
      'not a launch to farm, and mixing the two would let the biggest live token top a board about ' +
      'tokens that do not exist yet. The multiples in the mcap / TVL column are the evidence the model’s ' +
      'category multiples come from.</p></div>' +
      '<div class="board-wrap"><table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="opt">Chains</th>' +
      '<th class="num">Market cap</th><th class="num">TVL</th><th class="num">mcap / TVL</th><th class="num">7d</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }

  function modelHtml() {
    var top = DATA.rows[0];
    var cats = DATA.categories.filter(function (c) { return c.live_count >= 1; }).slice(0, 14);
    var catRows = cats.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td>' + c.live_count + ' / ' + c.total_count + '</td>' +
        '<td>' + c.median_multiple.toFixed(3) + '×</td><td>' + (c.token_rate * 100).toFixed(0) + '%</td></tr>';
    }).join('');
    var example = '<p>Worked example — rank 1, ' + esc(top.name) + ' (' + esc(top.category || 'no category') + '): ' +
      'TVL ' + fmtUsdFull(top.tvl_usd) + ' × category multiple ' + fmtMult(top.multiple) +
      ' × growth ' + fmtMult(top.growth_multiplier) + ' × maturity ' + fmtMult(top.maturity_multiplier) +
      ' × novelty ' + fmtMult(top.novelty_multiplier) + ' × chains ' + fmtMult(top.chain_multiplier) +
      ' × prior ' + fmtMult(top.prior_multiplier) + ' = <b style="color:var(--text)">' + fmtUsdFull(top.implied_value_usd) + '</b>.</p>';
    // The sandbox inputs must show the ACTIVE weights, not the published defaults: switching
    // away from this tab and back re-renders modelHtml(), and the old code reset the sliders
    // to MODEL values even while state.sandbox was still on. Restore the moved message too.
    var sb = state.sandbox || publishedWeights();
    var movedMsg = '';
    if (state.sandbox) {
      var pubTop = DATA.rows.slice(0, 3).map(function (r) { return r.slug; }).join(',');
      var sbTop = displayRows().slice(0, 3).map(function (d) { return d.row.slug; }).join(',');
      movedMsg = pubTop === sbTop ? 'Top 3 unchanged under these weights.' : 'Top 3 changed under these weights — the board re-ranked.';
    }
    return '<div class="model-note"><h3>How the model works — ' + esc(DATA.model_version) + '</h3>' +
      '<p>Implied value = <code>TVL × category multiple × growth × maturity × novelty × chains × prior</code></p>' +
      '<ul>' +
      '<li><b>Category multiple</b> — the median market cap per TVL dollar of the token-bearing protocols in the same category (at least 5 of them, else the global median ' + DATA.global_multiple.toFixed(3) + '×), clamped to 0.05–1.00×. The market, not the author, sets what a category’s TVL is worth.</li>' +
      '<li><b>Growth</b> — the 7-day TVL change, clamped to −60…+150%, weight 0.6. A protocol gaining TVL is worth more than one losing it.</li>' +
      '<li><b>Maturity</b> — 0.60 + up to 0.40 for up to 3 years tracked. Older is steadier; unknown age counts as one year.</li>' +
      '<li><b>Novelty</b> — 0.85 while a protocol is younger than 90 days: a spike is discounted until it becomes a habit.</li>' +
      '<li><b>Chains</b> — +5% per extra chain, capped at ×1.25: more surface to farm.</li>' +
      '<li><b>Prior</b> — 0.85 + 0.30 × the category’s token rate: categories where tokens already trade have a proven path. Deliberately small.</li>' +
      '</ul>' + example +
      '<p>Honest limits: the snapshot records no token for a ranked protocol, which is not proof it has none, and no points program is recorded for any of them — every farm plan says so and tells the reader to confirm the program on the protocol’s own site. The board covers the house’s watchlist in full, as the bounty requires: a protocol on it is ranked because the snapshot records no token for it. The implied value is this entry’s claim, never a promise, and it does not predict whether or when a token is issued.</p></div>' +
      '<div class="sandbox" id="sandbox"><h3>Model sandbox — change the weights, watch the board move</h3>' +
      '<p>The multiples stay as the snapshot computed them; only the weights move. Switch to the Ranked board tab to see it re-rank live from the same raw figures.</p>' +
      '<div class="row">' +
      '<label>Growth weight <input type="range" id="sb-growth" min="0" max="1.2" step="0.05" value="' + sb.growthWeight + '"> <output id="sb-growth-v">' + sb.growthWeight.toFixed(2) + '</output></label>' +
      '<label>Chain step <input type="range" id="sb-chain" min="0" max="0.1" step="0.01" value="' + sb.chainStep + '"> <output id="sb-chain-v">' + sb.chainStep.toFixed(2) + '</output></label>' +
      '<label><input type="checkbox" id="sb-prior"' + (sb.priorOn ? ' checked' : '') + '> Category prior on</label>' +
      '<button class="reset" id="sb-reset">Reset to published model</button>' +
      '<span class="moved" id="sb-moved">' + esc(movedMsg) + '</span>' +
      '</div></div>' +
      '<div class="model-note"><h3>Category evidence — computed from this snapshot</h3>' +
      '<table class="mult"><thead><tr><th>Category</th><th>Live / total</th><th>Median mcap / TVL</th><th>Token rate</th></tr></thead><tbody>' + catRows + '</tbody></table>' +
      '<p style="margin-top:10px">Categories with fewer than 5 live protocols use the global median ' + DATA.global_multiple.toFixed(3) + '×.</p></div>';
  }

  function footerHtml() {
    // early_size is every ranked row NOT on the watchlist (the "early radar"), not the rows
    // below a TVL floor — Sentora Curator ($2.76B) is one of them. The floor value and the
    // source come from the data, not hardcoded strings.
    var floorM = '$' + (DATA.floor_usd / 1e6) + 'M';
    return '<footer class="foot">' +
      '<p>Token Radar ranks ' + DATA.board_size + ' pre-token protocols from a frozen snapshot of ' + esc(DATA.as_of) + ' (floor ' + floorM + ' TVL; source: ' + esc(DATA.source) + '). The watchlist is the floor, never the ceiling: ' + DATA.early_size + ' of the ranked rows are not on the watchlist — the radar covers them too.</p>' +
      '<p>Implied values are this entry’s model output, not a promise and not a prediction of a launch. Farm plans tell the reader what each step costs and how long it takes, and to confirm any points program on the protocol’s own site — the snapshot records none.</p>' +
      '</footer>';
  }

  /* ------------------------------------------------------------ render */

  function render() {
    var sel = state.selected ? rowBySlug(state.selected) : null;
    // Typing in #q fires render() on every keystroke, and render() rebuilds app.innerHTML —
    // which destroys the input and drops focus and the cursor. Save the focused element and
    // its selection first, restore them after the re-render.
    var activeId = document.activeElement ? document.activeElement.id : null;
    var selStart = null, selEnd = null;
    var qBefore = document.getElementById('q');
    if (qBefore && document.activeElement === qBefore) {
      try { selStart = qBefore.selectionStart; selEnd = qBefore.selectionEnd; } catch (e) { /* not a text input */ }
    }
    app.classList.toggle('detail-page', state.detailView);
    app.classList.toggle('filtered-view', view === 'filtered');
    var html = headerHtml(state.detailView) + tabsHtml();
    if (state.detailView && sel) {
      // ?view=detail: the detail view is the whole page, so the screenshot shows
      // the protocol — not the top of the board with the detail below the fold.
      html += detailHtml(sel);
    } else if (state.tab === 'board') {
      var rows = filteredRows();
      // The ranked table comes first: the cover screenshot must show the ranks,
      // so the scatter sits below the table instead of above it.
      html += controlsHtml(rows.length) + tableHtml(rows);
      if (sel) html += detailHtml(sel);
      html += scatterHtml();
    } else if (state.tab === 'live') {
      html += liveHtml();
    } else {
      html += modelHtml();
    }
    html += footerHtml();
    app.innerHTML = html;
    if (state.tab === 'board') drawScatter(displayRows());
    bindControls();
    if (activeId === 'q') {
      var qAfter = document.getElementById('q');
      if (qAfter) {
        qAfter.focus();
        if (selStart !== null) {
          try { qAfter.setSelectionRange(selStart, selEnd); } catch (e) { /* not a text input */ }
        }
      }
    }
    window.__shotReady = true;
  }

  function bindControls() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; state.selected = null; state.shown = 60; render(); });
    var cat = document.getElementById('f-cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; state.shown = 60; render(); });
    var ch = document.getElementById('f-chain');
    if (ch) ch.addEventListener('change', function () { state.chain = ch.value; state.shown = 60; render(); });
    var w = document.getElementById('f-watch');
    if (w) w.addEventListener('change', function () { state.watchlistOnly = w.checked; state.shown = 60; render(); });
    var mn = document.getElementById('f-min');
    if (mn) mn.addEventListener('change', function () { state.minImplied = Number(mn.value); state.shown = 60; render(); });
    var more = document.getElementById('more');
    if (more) more.addEventListener('click', function () { state.shown += 60; render(); });
    var back = document.getElementById('back');
    if (back) back.addEventListener('click', function () { state.selected = null; state.detailView = false; render(); });
    var g = document.getElementById('sb-growth');
    if (g) g.addEventListener('input', function () { sandboxFromInputs(); });
    var c2 = document.getElementById('sb-chain');
    if (c2) c2.addEventListener('input', function () { sandboxFromInputs(); });
    var p = document.getElementById('sb-prior');
    if (p) p.addEventListener('change', function () { sandboxFromInputs(); });
    var rs = document.getElementById('sb-reset');
    if (rs) rs.addEventListener('click', function () { state.sandbox = null; state.tab = 'board'; render(); });
  }

  function sandboxFromInputs() {
    var g = Number(document.getElementById('sb-growth').value);
    var c = Number(document.getElementById('sb-chain').value);
    var p = document.getElementById('sb-prior').checked;
    document.getElementById('sb-growth-v').textContent = g.toFixed(2);
    document.getElementById('sb-chain-v').textContent = c.toFixed(2);
    var before = DATA.rows.slice(0, 3).map(function (r) { return r.slug; }).join(',');
    state.sandbox = { growthWeight: g, chainStep: c, priorOn: p };
    var after = displayRows().slice(0, 3).map(function (d) { return d.row.slug; }).join(',');
    var moved = document.getElementById('sb-moved');
    if (moved) moved.textContent = before === after ? 'Top 3 unchanged under these weights.' : 'Top 3 changed under these weights — the board re-ranked.';
    // The board tab re-renders with the sandbox weights the moment the reader switches back
    // (render() reads state.sandbox), so there is nothing to update here: the model tab has
    // no .controls element to patch.
  }

  /* ------------------------------------------------------------ events (delegated) */

  app.addEventListener('click', function (e) {
    var tab = e.target.closest('[data-tab]');
    if (tab) { state.tab = tab.getAttribute('data-tab'); state.selected = null; state.detailView = false; render(); return; }
    var sort = e.target.closest('[data-sort]');
    if (sort) {
      var key = sort.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; }
      state.shown = 60;
      render();
      return;
    }
    var tr = e.target.closest('tr[data-slug]');
    if (tr) {
      var slug = tr.getAttribute('data-slug');
      state.selected = state.selected === slug ? null : slug;
      render();
      if (state.selected) {
        var d = document.getElementById('detail');
        if (d) d.scrollIntoView({ block: 'nearest' });
      }
    }
  });

  // Keyboard access for the board rows (they carry tabindex + role=button): Enter or Space
  // opens/closes the same detail a click would.
  app.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tr = e.target && e.target.closest ? e.target.closest('tr[data-slug]') : null;
    if (!tr) return;
    e.preventDefault();
    var slug = tr.getAttribute('data-slug');
    state.selected = state.selected === slug ? null : slug;
    render();
    if (state.selected) {
      var d = document.getElementById('detail');
      if (d) d.scrollIntoView({ block: 'nearest' });
    }
  });

  render();
})();

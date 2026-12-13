// Token Launch Radar dashboard — renders window.RADAR (data.js) with no network.
(function () {
  var R = window.RADAR;
  var rows = R.rows.slice();
  var selected = rows[0] ? rows[0].slug : null;
  var maxVal = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
    return '$' + v;
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="flat">—</span>';
    var cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
    var sign = v > 0 ? '+' : '';
    return '<span class="' + cls + '">' + sign + v.toFixed(1) + '%</span>';
  }
  function ageText(r) {
    if (r.age_days === null) return 'unknown';
    if (r.age_days >= 365) return (r.age_days / 365).toFixed(1) + ' yrs';
    return r.age_days + ' days';
  }

  // Header stats + method card
  var totalImplied = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  el('stats').innerHTML =
    stat(rows.length, 'pre-token ranked') +
    stat(R.watchlist_count + '/' + R.watchlist_count, 'watchlist covered') +
    stat(money(totalImplied), 'total implied value') +
    stat(R.live_count, 'live tokens set aside');
  function stat(v, label) {
    return '<div class="stat"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>';
  }
  var topCats = R.categories.slice(0, 4).map(function (c) {
    return esc(c.name) + ' <code>' + c.multiple.toFixed(2) + 'x</code> (' + c.peers + ' peers)';
  }).join(' · ');
  el('method').innerHTML = '<div class="card"><b>How the value is priced.</b> ' +
    'Protocols whose token already trades set the price of TVL: for each category we take the ' +
    'median <code>mcap / TVL</code> of its live peers in this snapshot (global median <code>' +
    R.global_multiple.toFixed(2) + 'x</code>; ' + topCats + '), shrink thin categories toward it, ' +
    'then adjust for 7-day TVL momentum, years tracked with no token recorded, and chain breadth. ' +
    'Wrapped, staked, bridged and exchange products are excluded — their token already trades. ' +
    'Snapshot as of <b>' + esc(R.as_of) + '</b>; the board covers every watchlist protocol and reaches ' +
    'below the $50M floor for the early ones.</div>';
  el('source').textContent = 'Source: ' + R.source + ' · ' + R.total_protocols +
    ' protocols tracked, ' + R.pretoken_count + ' pre-token candidates after exclusions.';

  // Filter options
  function fill(id, values) {
    var sel = el(id);
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      sel.appendChild(o);
    });
  }
  function uniq(list) { return Array.from(new Set(list)).sort(); }
  fill('cat', uniq(rows.map(function (r) { return r.category; })));
  fill('chain', uniq(rows.flatMap(function (r) { return r.chains; })));
  fill('signal', uniq(rows.map(function (r) { return r.signal; })));

  function visible() {
    var q = el('q').value.trim().toLowerCase();
    var cat = el('cat').value, chain = el('chain').value, sig = el('signal').value;
    var watchOnly = el('watchOnly').checked;
    var out = rows.filter(function (r) {
      if (watchOnly && !r.on_watchlist) return false;
      if (cat && r.category !== cat) return false;
      if (chain && r.chains.indexOf(chain) === -1) return false;
      if (sig && r.signal !== sig) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var sort = el('sort').value;
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      change: function (a, b) { return (b.change_7d || -999) - (a.change_7d || -999); },
      age: function (a, b) { return (b.age_days || -1) - (a.age_days || -1); },
      name: function (a, b) { return a.name.localeCompare(b.name); },
    }[sort];
    return out.sort(by);
  }

  function renderBoard() {
    var list = visible();
    el('count').textContent = 'Showing ' + list.length + ' of ' + rows.length;
    el('empty').hidden = list.length > 0;
    el('rows').innerHTML = list.map(function (r) {
      var badge = r.on_watchlist
        ? '<span class="badge">watchlist</span>'
        : '<span class="badge early">' + (r.tvl_usd >= R.floor_usd ? 'off-list' : 'early') + '</span>';
      var barW = Math.max(2, Math.round(100 * Math.log10(r.implied_value_usd) / Math.log10(maxVal)));
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selected ? ' class="sel"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + badge +
        '<div class="pmeta">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) +
        (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>' +
        '<td class="sig">' + esc(r.signal) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num val">' + money(r.implied_value_usd) + '</td>' +
        '<td class="barcell"><div class="bar"><i style="width:' + barW + '%"></i></div></td></tr>';
    }).join('');
    Array.prototype.forEach.call(el('rows').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug')); });
    });
  }

  function renderDetail() {
    var r = rows.find(function (x) { return x.slug === selected; }) || rows[0];
    if (!r) { el('detail').innerHTML = ''; return; }
    selected = r.slug;
    el('detail').innerHTML =
      '<h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
      '<div class="slug">' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' +
      (r.on_watchlist ? 'on the $50M watchlist'
        : r.tvl_usd >= R.floor_usd ? 'above the floor, off the house watchlist'
        : 'early: below the $50M floor') + '</div>' +
      '<div class="kv">' +
      kv('Implied launch value', money(r.implied_value_usd)) +
      kv('TVL', money(r.tvl_usd)) +
      kv('7-day TVL change', r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') +
      kv('Pre-token age', ageText(r)) +
      kv('Category multiple', r.multiple.toFixed(2) + 'x mcap/TVL') +
      kv('Live peers priced from', String(r.peers)) +
      '</div>' +
      '<p class="why">Why it ranks here: ' + money(r.tvl_usd) + ' of TVL priced at the ' +
      esc(r.category) + ' live-peer median (' + r.multiple.toFixed(2) + 'x), adjusted for ' +
      'momentum, ' + ageText(r) + ' tracked with no token recorded, and ' +
      r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') +
      ' (' + esc(r.chains.join(', ')) + '). Signal: ' + esc(r.signal) + '.</p>' +
      '<h3>Farm plan</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
  }
  function kv(k, v) { return '<div><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; }

  function select(slug) { selected = slug; renderBoard(); renderDetail(); }

  ['q', 'cat', 'chain', 'signal', 'watchOnly', 'sort'].forEach(function (id) {
    el(id).addEventListener('input', renderBoard);
    el(id).addEventListener('change', renderBoard);
  });

  // Deep-linkable views for screenshots: ?view=detail&slug=… / ?view=filtered&cat=…
  var params = new URLSearchParams(location.search);
  if (params.get('cat')) el('cat').value = params.get('cat');
  if (params.get('chain')) el('chain').value = params.get('chain');
  if (params.get('q')) el('q').value = params.get('q');
  if (params.get('watch') === '1') el('watchOnly').checked = true;
  if (params.get('slug')) selected = params.get('slug');

  renderBoard();
  renderDetail();
})();

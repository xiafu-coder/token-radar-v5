// The board page: everything rendered from the model's own numbers in data.js.
// The detail view rebuilds a protocol's implied value term by term from the same
// coefficient tables the cover shows, so the page and the program agree.
(() => {
  const R = window.RADAR;
  const $ = (id) => document.getElementById(id);
  const fmtMoney = (v) => {
    if (!isFinite(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
    if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(0) + "k";
    return "$" + v.toFixed(0);
  };
  const fmtPct = (v) => (v * 100).toFixed(1) + "%";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---- cover ----
  $("version").textContent = "model " + R.report.model_version;
  $("asOf").textContent = R.as_of;
  $("source").textContent = R.source;
  $("floor").textContent = R.floor_usd.toLocaleString("en-US");
  $("claim").textContent =
    "Implied value = launch value x token odds, both fitted from this snapshot and tested out of sample: " +
    "value held-out median x" + R.report.value_fit.model_metric.toFixed(2) +
    " (TVL-only x" + R.report.value_fit.baseline_metric.toFixed(2) + "), odds out-of-fold AUC " +
    R.report.odds_fit.model_metric.toFixed(3) + " (age-only " + R.report.odds_fit.baseline_metric.toFixed(3) + "). " +
    R.report.bootstrap_runs + " seeded bootstrap refits put a P25-P75 band and a rank range on every row.";

  const led = $("ledger");
  led.innerHTML = R.report.ledger.map((b) =>
    '<div class="cell' + (b.key === "ranked" ? " ranked" : "") + '"><div class="n">' + b.count + '</div><div class="l">' + esc(b.label) + "</div></div>"
  ).join("");
  $("proof").innerHTML = R.report.proof.map((p) =>
    '<span class="' + (p.pass ? "" : "fail") + '"><span class="tick">' + (p.pass ? "✓" : "✗") + "</span>" + esc(p.label) + " — " + esc(p.value) + "</span>"
  ).join("");

  // ---- coefficient tables ----
  const coefRows = (tb, terms, mode) => {
    tb.innerHTML = terms.map((t) => {
      const eff = mode === "mult" ? "x" + t.effect.toFixed(3) : t.effect.toFixed(3);
      const hasCi = !(t.ci_lo === 0 && t.ci_hi === 0);
      const lo = !hasCi ? "—" : mode === "mult" ? "x" + t.ci_lo.toFixed(3) : t.ci_lo.toFixed(3);
      const hi = !hasCi ? "—" : mode === "mult" ? "x" + t.ci_hi.toFixed(3) : t.ci_hi.toFixed(3);
      return '<tr class="' + t.status + '"><td>' + esc(t.name) + '</td><td class="num">' + eff +
        '</td><td class="num">' + lo + " … " + hi + '</td><td>' + t.status + "</td></tr>";
    }).join("");
  };
  coefRows($("valueTerms").tBodies[0], R.report.value_terms, "mult");
  coefRows($("oddsTerms").tBodies[0], R.report.odds_terms, "logit");
  $("valueFit").textContent = R.report.value_fit.metric_name + ", n=" + R.report.value_fit.n;
  $("oddsFit").textContent = R.report.odds_fit.metric_name + ", n=" + R.report.odds_fit.n;
  $("valueFoot").textContent = R.report.value_fit.footnote;
  $("oddsFoot").textContent = R.report.odds_fit.footnote;
  const pt = $("placeboTable");
  if (R.report.placebo.length) {
    pt.tBodies[0].innerHTML = R.report.placebo.map((p) =>
      "<tr><td>" + esc(p.name) + '</td><td class="num">' + p.effect.toFixed(3) + '</td><td class="num">' +
      p.ci_lo.toFixed(3) + " … " + p.ci_hi.toFixed(3) + "</td><td>" + esc(p.verdict) + "</td></tr>"
    ).join("");
    pt.style.display = "";
  } else pt.style.display = "none";

  // ---- board table ----
  const keptValue = R.report.value_terms.filter((t) => t.status === "kept");
  const keptOdds = R.report.odds_terms.filter((t) => t.status === "kept");
  const xOf = (row, t) => {
    switch (t.name) {
      case "intercept": return 1;
      case "log_tvl": return row.log_tvl;
      case "log_tvl_sq": return row.log_tvl_sq;
      case "growth": return row.growth;
      case "log_age": return row.log_age;
      case "age_known": return row.age_known;
      case "log_chains": return row.log_chains;
      case "eth_present": return row.eth_present;
      case "category_known": return row.category_known;
      default:
        if (t.name.startsWith("group:")) return row.group === t.name.slice(6) ? 1 : 0;
        return 0;
    }
  };
  const rebuildLaunch = (row) => Math.pow(10, keptValue.reduce((a, t) => a + Math.log10(t.effect) * xOf(row, t), 0));
  const rebuildOdds = (row) => 1 / (1 + Math.exp(-keptOdds.reduce((a, t) => a + t.effect * xOf(row, t), 0)));

  let view = "ALL", q = "", cat = "", floorPos = 0, sortK = "rank", sortDir = 1;
  const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  for (const c of cats) {
    const o = document.createElement("option");
    o.value = c; o.textContent = "category: " + c;
    $("catSel").appendChild(o);
  }
  const netHr = (r) => r.farm.net_per_hour_usd;
  const val = (r, k) => {
    if (k === "farm") return netHr(r);
    if (k === "chains") return r.chains.join(", ");
    if (k === "name") return r.name.toLowerCase();
    if (k === "category") return r.category || "zzz";
    return r[k];
  };
  const filtered = () => R.rows.filter((r) =>
    (view === "ALL" || r.farm.verdict === view) &&
    (!cat || r.category === cat) &&
    r.farm.position_usd >= floorPos &&
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q))
  );
  const renderRows = () => {
    const rows = filtered().sort((a, b) => {
      const va = val(a, sortK), vb = val(b, sortK);
      const c = va < vb ? -1 : va > vb ? 1 : 0;
      return (a.rank - b.rank || c) * (sortK === "rank" ? 1 : sortDir) || (sortK === "rank" ? 0 : a.rank - b.rank);
    });
    $("count").textContent = rows.length + " of " + R.rows.length + " rows";
    $("rows").tBodies[0].innerHTML = rows.map((r) =>
      '<tr data-slug="' + esc(r.slug) + '">' +
      '<td class="num">' + r.rank + '<span class="fitline"> ' + r.rank_lo + "-" + r.rank_hi + "</span></td>" +
      '<td class="name">' + (r.watch ? '<span class="watchmark" title="watchlist">▲</span>' : "") + esc(r.name) + "</td>" +
      "<td>" + esc(r.category || "—") + "</td>" +
      '<td class="num">' + fmtMoney(r.tvl_usd) + "</td>" +
      '<td class="num">' + (r.change_7d === null ? "—" : fmtPct(r.change_7d / 100)) + "</td>" +
      '<td class="num">' + (r.age_days === null ? "—" : r.age_days + "d") + "</td>" +
      '<td class="num">' + fmtMoney(r.launch_value_usd) + "</td>" +
      '<td class="num">' + fmtPct(r.token_odds) + "</td>" +
      '<td class="num"><b>' + fmtMoney(r.implied_value_usd) + "</b></td>" +
      '<td class="num fitline">' + fmtMoney(r.band_low) + "–" + fmtMoney(r.band_high) + "</td>" +
      '<td class="num">' + netHr(r).toFixed(3) + "</td>" +
      '<td class="verdict ' + r.farm.verdict + '">' + r.farm.verdict + "</td></tr>"
    ).join("");
  };
  document.querySelectorAll("#rows th").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    if (k === sortK) sortDir = -sortDir; else { sortK = k; sortDir = 1; }
    renderRows();
  }));
  $("rows").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-slug]");
    if (tr) openDetail(tr.dataset.slug);
  });
  const tabBtns = document.querySelectorAll("#verdictTabs button");
  tabBtns.forEach((b) => b.addEventListener("click", () => {
    tabBtns.forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    view = b.dataset.v;
    renderRows();
  }));
  $("search").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); renderRows(); });
  $("catSel").addEventListener("change", (e) => { cat = e.target.value; renderRows(); });
  $("floorPos").addEventListener("input", (e) => { floorPos = Number(e.target.value) || 0; renderRows(); });
  $("csv").addEventListener("click", () => {
    const head = "rank,slug,name,category,tvl_usd,change_7d,age_days,launch_value_usd,token_odds,implied_value_usd,band_low,band_high,net_per_hour,verdict";
    const lines = filtered().map((r) =>
      [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.category || "", r.tvl_usd, r.change_7d, r.age_days,
        r.launch_value_usd, r.token_odds, r.implied_value_usd, r.band_low, r.band_high, netHr(r), r.farm.verdict].join(",")
    );
    const blob = new Blob([head + "\n" + lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "token-launch-radar.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // ---- detail view: the derivation a reader can redo ----
  const rowLine = (t, row) => {
    const x = xOf(row, t);
    const contrib = Math.log10(t.effect) * x;
    return '<tr><td>' + esc(t.name) + '</td><td class="num">x' + x.toFixed(2) + '</td><td class="num">x' + t.effect.toFixed(3) +
      '</td><td class="num">10^' + contrib.toFixed(4) + "</td></tr>";
  };
  const openDetail = (slug) => {
    const r = R.rows.find((x) => x.slug === slug);
    if (!r) return;
    $("dName").textContent = r.name + " — rank " + r.rank + " (bootstrap range " + r.rank_lo + "-" + r.rank_hi + ")";
    $("dMeta").textContent =
      (r.watch ? "watchlist · " : "") + (r.category || "no category") + " · " + r.chains.join(", ") +
      " · TVL " + fmtMoney(r.tvl_usd) + " · 7d " + (r.change_7d === null ? "—" : fmtPct(r.change_7d / 100)) +
      " · age " + (r.age_days === null ? "unknown" : r.age_days + " days");
    $("dValue").tBodies[0].innerHTML =
      '<tr><td>launch value = 10^(sum of term contributions)</td><td></td><td></td></tr>' +
      keptValue.map((t) => rowLine(t, r)).join("") +
      '<tr><td><b>launch value</b></td><td></td><td></td><td class="num"><b>' + fmtMoney(rebuildLaunch(r)) + "</b></td></tr>" +
      '<tr><td>token odds (logistic of kept terms)</td><td></td><td></td><td class="num"><b>' + fmtPct(rebuildOdds(r)) + "</b></td></tr>" +
      '<tr><td><b>implied = launch x odds</b></td><td></td><td></td><td class="num"><b>' + fmtMoney(r.implied_value_usd) + "</b></td></tr>" +
      '<tr><td>bootstrap P25-P75</td><td></td><td></td><td class="num">' + fmtMoney(r.band_low) + " – " + fmtMoney(r.band_high) + "</td></tr>";
    const agree = Math.abs(rebuildLaunch(r) - r.launch_value_usd) / Math.max(1, r.launch_value_usd) < 0.01 &&
      Math.abs(rebuildOdds(r) - r.token_odds) < 0.005;
    $("dAgree").textContent = agree
      ? "The page recomputed the same launch value and odds from the cover's coefficients — the page and the program agree."
      : "Page rebuild differs from the program's stored values — check the coefficient tables.";
    const f = r.farm;
    const costs = f.gas_in_usd + f.gas_weekly_usd * (f.horizon_days / 7) + f.gas_out_usd + f.fees_usd + f.opportunity_usd;
    $("dFarm").tBodies[0].innerHTML = [
      ["position", "$" + f.position_usd],
      ["horizon", f.horizon_days + " days"],
      ["gas in / weekly / out", "$" + f.gas_in_usd + " / $" + f.gas_weekly_usd + " / $" + f.gas_out_usd],
      ["entry+exit fees (0.3% x2)", "$" + f.fees_usd.toFixed(2)],
      ["deposit carry (stated APR)", "$" + f.carry_usd.toFixed(2)],
      ["capital cost at T-bill rate", "$" + f.opportunity_usd.toFixed(2)],
      ["total costs", "$" + costs.toFixed(2)],
      ["net after carry", "$" + f.net_after_carry_usd.toFixed(2)],
      ["net per hour", "$" + f.net_per_hour_usd.toFixed(3)],
      ["assumed farmers", f.farmers_n.toLocaleString("en-US")],
      ["break-even drop share", f.breakeven_drop_pct >= 9999 ? "unreachable" : f.breakeven_drop_pct + "%"],
      ["verdict", f.verdict],
    ].map(([k, v]) => '<tr><td>' + k + '</td><td class="num">' + v + "</td></tr>").join("");
    $("dSens").textContent = "Airdrop to a farmer of the assumed size: " + f.airdrop_at_pcts.map(
      (s) => s.drop_pct + "% drop = " + fmtMoney(s.airdrop_usd)
    ).join("; ") + ". " + R.report.farm.verdict_rule;
    $("dSteps").innerHTML = r.farm_steps.map((s) => "<li>" + esc(s) + "</li>").join("");
    $("detail").classList.remove("hidden");
    $("detail").scrollIntoView({ behavior: "instant", block: "start" });
  };
  $("close").addEventListener("click", () => $("detail").classList.add("hidden"));

  // ---- live view ----
  $("liveRows").tBodies[0].innerHTML = R.live.map((p) =>
    "<tr><td>" + esc(p.name) + "</td><td>" + esc(p.category || "—") + '</td><td class="num">' + fmtMoney(p.tvl_usd) +
    '</td><td class="num">' + fmtMoney(p.mcap_usd || 0) + '</td><td class="num">' + (p.change_7d === null ? "—" : fmtPct(p.change_7d / 100)) + "</td></tr>"
  ).join("");

  // ---- footer assumptions ----
  const F = R.report.farm;
  $("assumptions").textContent =
    "Farm assumptions, all stated: gas by first chain (" + Object.entries(F.gas_usd).slice(0, 5).map(([k, v]) => k + " $" + v).join(", ") +
    ", others in the code); deposit carry APR by group (" + Object.entries(F.carry_apr).map(([k, v]) => k + " " + (v * 100).toFixed(1) + "%").join(", ") +
    "); capital cost at the T-bill rate " + (F.tbill_apr * 100).toFixed(1) + "%; " + F.position_tiers + "; " + F.hold_rule + "; " +
    F.farmers_rule + ". Verdicts: " + F.verdict_rule + ".";
  $("caveat").textContent = R.report.comparable_cap_note + " Nothing here is financial advice; the board is a ranking built from one snapshot.";
  renderRows();
})();

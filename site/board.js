{
  const R = window.RCOC, C = R.C;
  const $ = id => document.getElementById(id);
  const KEY = "rcoc-idtoken";
  let token = "", me = null, items = [], tab = "open";

  R.demoBanner();

  const store = {
    get() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } },
    set(v) { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch (e) { /* storage blocked */ } }
  };
  try { tab = localStorage.getItem("rcoc-tab") || "open"; } catch (e) { /* storage blocked */ }

  // ---------- sign-in ----------
  function showSignin(msg) {
    token = ""; store.set("");
    $("app").hidden = true;
    $("signin").hidden = false;
    $("signin-err").textContent = msg || "";
    const g = $("gbtn");
    if (R.DEMO) {
      g.innerHTML = '<button class="btn" type="button" id="demo-in">Continue as a demo member</button>';
      $("demo-in").addEventListener("click", () => signedIn("demo"));
    } else if (!C.GOOGLE_CLIENT_ID) {
      g.innerHTML = "";
      $("signin-err").textContent = "Sign-in isn't set up yet: add GOOGLE_CLIENT_ID to config.js.";
    } else {
      loadGoogle().then(() => {
        google.accounts.id.initialize({ client_id: C.GOOGLE_CLIENT_ID, callback: r => signedIn(r.credential), auto_select: true });
        g.innerHTML = "";
        google.accounts.id.renderButton(g, { theme: "filled_blue", size: "large", shape: "pill", text: "signin_with" });
        google.accounts.id.prompt();
      }).catch(() => { $("signin-err").textContent = "Google sign-in didn't load. Check your connection and refresh."; });
    }
  }
  function loadGoogle() {
    if (window.google && google.accounts) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  function signedIn(t) {
    token = t; store.set(t);
    $("signin").hidden = true;
    $("app").hidden = false;
    refresh();
  }
  $("signout").addEventListener("click", () => {
    if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    showSignin("");
  });

  // ---------- data ----------
  async function api(action, data) {
    try { return await R.call(action, Object.assign({ idToken: token }, data || {})); }
    catch (e) { if (e.signin) showSignin(e.message); throw e; }
  }
  async function refresh() {
    $("err").textContent = "";
    if (!items.length) $("list").innerHTML = '<p class="muted">Loading pickups…</p>';
    try {
      const res = await api("board");
      me = res.me; items = res.items;
      $("hello").textContent = "Signed in as " + me.name + (me.role === "officer" ? " (officer)" : "");
      $("stats").innerHTML =
        '<div class="stat"><b>' + res.stats.delivered + "</b><span>pickups delivered</span></div>" +
        '<div class="stat"><b>' + res.stats.pounds + " lb</b><span>of food collected</span></div>" +
        '<div class="stat"><b>' + res.stats.mine + "</b><span>delivered by you</span></div>";
      render();
    } catch (e) { if (!e.signin) $("err").textContent = e.message; }
  }
  $("refresh").addEventListener("click", refresh);

  // ---------- render ----------
  const sortKey = i => i.date + " " + i.start;
  const active = s => s === "Claimed" || s === "Picked up";
  const lists = {
    open: () => items.filter(i => i.status === "Open"),
    mine: () => items.filter(i => i.mine).sort((a, b) => (active(b.status) - active(a.status)) || (active(a.status) ? sortKey(a).localeCompare(sortKey(b)) : sortKey(b).localeCompare(sortKey(a)))),
    all: () => items.slice()
  };

  function render() {
    document.querySelectorAll("#tabs button").forEach(b => {
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      b.querySelector(".n").textContent = " " + lists[b.dataset.tab]().length;
    });
    let list = lists[tab]();
    if (tab !== "mine") list.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    if (!list.length) {
      $("list").innerHTML = '<div class="empty">' + (tab === "open" ? "No open pickups right now. Nice work!" : tab === "mine" ? "You haven't claimed any pickups yet. Check the Open tab." : "Nothing here yet.") + "</div>";
      return;
    }
    let html = "", lastDay = "";
    list.forEach(i => {
      const day = tab === "mine" ? (active(i.status) ? "Coming up" : "Done") : R.fmtDay(i.date);
      if (day !== lastDay) { html += '<h2 class="day">' + R.esc(day) + "</h2>"; lastDay = day; }
      html += card(i);
    });
    $("list").innerHTML = html;
  }

  function card(i) {
    const canAct = i.mine || (me && me.role === "officer");
    const when = (tab === "mine" ? R.fmtDay(i.date) + ", " : "") + R.fmtTime(i.start) + " to " + R.fmtTime(i.end);
    const pill = '<span class="pill ' + R.esc(i.status.split(" ")[0]) + '">' + R.esc(i.status === "Claimed" || i.status === "Picked up" ? i.status + (i.mine ? " by you" : " · " + i.claimer) : i.status) + "</span>";
    const badges = (i.handoff ? '<span class="badge">Hand-off in person</span>' : '<span class="badge">Left out</span>') + (i.fridge ? '<span class="badge cold">Keep cold</span>' : "");
    let details = "";
    if (i.address) {
      const maps = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(i.address);
      details = '<dl class="details">' +
        "<dt>Donor</dt><dd>" + R.esc(i.name) + "</dd>" +
        '<dt>Address</dt><dd><a href="' + R.esc(maps) + '" target="_blank" rel="noopener">' + R.esc(i.address) + "</a></dd>" +
        (i.phone ? '<dt>Phone</dt><dd><a href="tel:' + R.esc(i.phone.replace(/[^\d+]/g, "")) + '">' + R.esc(i.phone) + "</a></dd>" : "") +
        "<dt>Where</dt><dd>" + R.esc(i.spot) + "</dd>" +
        (i.notes ? "<dt>Notes</dt><dd>" + R.esc(i.notes) + "</dd>" : "") +
        (i.photo && /^https:/.test(i.photo) ? '<dt>Photo</dt><dd><a href="' + R.esc(i.photo) + '" target="_blank" rel="noopener">Open photo</a></dd>' : "") +
        "</dl>";
    }
    let actions = "";
    if (i.status === "Open") actions = '<button class="btn small" type="button" data-act="claim" data-id="' + R.esc(i.id) + '">Claim this pickup</button>';
    else if (i.status === "Claimed" && canAct) actions = '<button class="btn green small" type="button" data-act="pickup" data-id="' + R.esc(i.id) + '">Mark picked up</button><button class="btn ghost small" type="button" data-act="release" data-id="' + R.esc(i.id) + '">I can\'t make it</button>';
    else if (i.status === "Picked up" && canAct) actions = '<label class="sr" for="lb-' + R.esc(i.id) + '" style="font-size:15px">Pounds</label><input type="number" inputmode="decimal" min="0" max="1000" step="0.5" id="lb-' + R.esc(i.id) + '" placeholder="e.g. 12"><button class="btn green small" type="button" data-act="deliver" data-id="' + R.esc(i.id) + '">Delivered to ' + R.esc(C.DROP_OFF.split(" in ")[0]) + "</button>";
    else if (i.status === "Delivered" && i.pounds) actions = '<span class="muted">' + R.esc(i.pounds) + " lb delivered</span>";
    return '<article class="job' + (i.mine && active(i.status) ? " mine" : "") + '">' +
      '<div class="head"><div><div class="time">' + R.esc(when) + '</div><div class="where">#' + R.esc(i.id) + " · " + R.esc(i.town || "Nearby") + " · " + R.esc(i.miles) + " mi from school</div></div>" + pill + "</div>" +
      '<p class="what"><b>' + R.esc(i.food) + "</b> · " + R.esc(i.amount) + "</p>" +
      '<div class="badges">' + badges + "</div>" + details +
      (actions ? '<div class="actions">' + actions + "</div>" : "") + "</article>";
  }

  $("tabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    try { localStorage.setItem("rcoc-tab", tab); } catch (err) { /* storage blocked */ }
    render();
  });

  $("list").addEventListener("click", async e => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    if (act === "release" && !b.dataset.sure) {
      b.dataset.sure = "1"; b.textContent = "Tap again to put it back on the board"; return;
    }
    const data = { id: id };
    if (act === "deliver") data.pounds = ($("lb-" + id) || {}).value || "";
    $("err").textContent = "";
    b.disabled = true;
    try {
      const res = await api(act, data);
      const at = items.findIndex(x => x.id === id);
      if (at >= 0) items[at] = res.item;
      R.toast({ claim: "Claimed! It's in My pickups.", release: "Released. It's back on the board.", pickup: "Marked picked up. The donor got an email.", deliver: "Delivered. Thank you!" }[act]);
      if (act === "claim") { tab = "mine"; try { localStorage.setItem("rcoc-tab", tab); } catch (err) { /* storage blocked */ } }
      if (act === "deliver") refresh(); else render();
    } catch (err) {
      if (!err.signin) { $("err").textContent = err.message; b.disabled = false; refresh(); }
    }
  });

  // start
  const saved = store.get();
  if (saved) signedIn(saved); else showSignin("");
}

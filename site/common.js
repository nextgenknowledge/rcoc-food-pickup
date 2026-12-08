// Shared helpers, the API client, and the demo-mode backend.
window.RCOC = (function () {
  const C = window.RCOC_CONFIG;
  const DEMO = !C.API_URL;

  // ---------- formatting ----------
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const toMin = t => { const p = t.split(":").map(Number); return p[0] * 60 + p[1]; };
  const fromMin = m => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
  const parseDay = s => { const p = s.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const at = (date, time) => { const d = parseDay(date); d.setMinutes(toMin(time)); return d; };
  function fmtTime(t) {
    const p = t.split(":").map(Number), h = p[0] % 12 || 12;
    return h + (p[1] ? ":" + pad(p[1]) : "") + (p[0] >= 12 ? " pm" : " am");
  }
  function fmtDay(s) {
    const d = parseDay(s), t = new Date(); t.setHours(0, 0, 0, 0);
    const diff = Math.round((d - t) / 864e5);
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    if (diff === -1) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }
  const windowText = (date, s, e) => fmtDay(date) + ", " + fmtTime(s) + " to " + fmtTime(e);

  function checkWindow(date, start, end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return "Pick a pickup day.";
    if (!/^\d{2}:\d{2}$/.test(start || "") || !/^\d{2}:\d{2}$/.test(end || "")) return "Pick a pickup window.";
    const s = toMin(start), e = toMin(end);
    if (e <= s) return "The window has to end after it starts.";
    if (e - s < 30) return "Give us at least 30 minutes.";
    if (e - s > C.MAX_WINDOW_HOURS * 60) return "Keep the window to " + C.MAX_WINDOW_HOURS + " hours or less so food isn't outside for long.";
    if (s < toMin(C.EARLIEST) || e > toMin(C.LATEST)) return "Pickups run between " + fmtTime(C.EARLIEST) + " and " + fmtTime(C.LATEST) + ".";
    if (at(date, end).getTime() < Date.now() + 30 * 60000) return "That window has already passed or is about to. Pick a later time.";
    const max = new Date(); max.setHours(0, 0, 0, 0); max.setDate(max.getDate() + C.MAX_DAYS_AHEAD);
    if (parseDay(date) > max) return "You can book up to " + C.MAX_DAYS_AHEAD + " days ahead.";
    return "";
  }

  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.textContent = ""; }, 3500);
  }

  function demoBanner() {
    if (!DEMO) return;
    const b = document.createElement("div");
    b.className = "demo";
    b.innerHTML = '<div class="wrap"><span><b>Demo mode.</b> Nothing is sent anywhere; made-up data is saved only in this browser.</span><button type="button" id="demo-reset">Reset demo data</button></div>';
    document.body.insertBefore(b, document.body.firstChild);
    b.querySelector("#demo-reset").addEventListener("click", () => { Mock.reset(); location.reload(); });
  }

  // ---------- API ----------
  async function call(action, data) {
    data = data || {};
    if (DEMO) {
      await new Promise(r => setTimeout(r, 300));
      return Mock.handle(action, data);
    }
    let res;
    try {
      res = await fetch(C.API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ action: action }, data)) });
    } catch (e) {
      throw new Error("We couldn't reach the server. Check your connection and try again.");
    }
    const j = await res.json().catch(() => ({ ok: false, error: "The server sent a strange reply. Please try again." }));
    if (!j.ok) {
      const err = new Error(String(j.error || "Something went wrong.").replace(/^SIGNIN: /, ""));
      err.signin = /^SIGNIN: /.test(j.error || "");
      throw err;
    }
    return j;
  }

  // ---------- demo backend (mirrors apps-script/Code.gs) ----------
  const Mock = (function () {
    const KEY = "rcoc-demo-v1";
    const ME = { email: "you@demo.club", name: "You (demo)", role: "member" };
    let db = null;

    function seed() {
      const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return ymd(x); };
      const now = new Date();
      const h = Math.min(Math.max(now.getHours() + 2, 9), 17);
      const row = (o) => Object.assign({ token: "demo" + o.id, phone: "", notes: "", photo: "", claimedBy: "", claimer: "", pounds: "", handoff: false, fridge: false }, o);
      return { rows: [
        row({ id: "0006", status: "Open", name: "Dana Kim", email: "dana@example.com", phone: "(555) 014-2290", address: "214 Maple St, Glen Rock, NJ", town: "Glen Rock", miles: "1.9", date: d(0), start: fromMin(h * 60), end: fromMin(h * 60 + 120), spot: "Front porch, blue cooler", food: "Canned & boxed, Bread & baked goods", amount: "2 grocery bags" }),
        row({ id: "0007", status: "Open", name: "Luis Ortega", email: "luis@example.com", address: "88 Godwin Ave, Ridgewood, NJ", town: "Ridgewood", miles: "0.8", date: d(1), start: "10:00", end: "12:00", spot: "Side door by the garage", food: "Produce", amount: "1 box of garden tomatoes and squash" }),
        row({ id: "0008", status: "Open", name: "Priya Shah", email: "priya@example.com", phone: "(555) 018-7731", address: "40 Franklin Tpke, Waldwick, NJ", town: "Waldwick", miles: "3.6", date: d(1), start: "15:00", end: "16:30", handoff: true, fridge: true, spot: "Hand to donor", food: "Dairy & eggs, Prepared food", amount: "Sealed party trays, 2 dozen eggs" }),
        row({ id: "0005", status: "Claimed", name: "Tom Becker", email: "tom@example.com", address: "12 Oak St, Ho-Ho-Kus, NJ", town: "Ho-Ho-Kus", miles: "2.4", date: d(2), start: "09:00", end: "11:00", spot: "Mailbox bench", food: "Canned & boxed, Snacks", amount: "3 bags", claimedBy: "maya@demo.club", claimer: "Maya R." }),
        row({ id: "0004", status: "Claimed", name: "Ellen Park", email: "ellen@example.com", phone: "(555) 011-4402", address: "5 Linwood Ave, Ridgewood, NJ", town: "Ridgewood", miles: "0.5", date: d(0), start: fromMin(Math.min(h + 1, 17) * 60), end: fromMin(Math.min(h + 1, 17) * 60 + 90), spot: "Back steps, cardboard box", notes: "Dog in the yard is friendly but stays behind the fence.", food: "Canned & boxed, Drinks", amount: "1 box and a case of water", claimedBy: ME.email, claimer: ME.name }),
        row({ id: "0003", status: "Delivered", name: "Sam Lee", email: "sam@example.com", address: "77 Wyckoff Ave, Wyckoff, NJ", town: "Wyckoff", miles: "3.1", date: d(-1), start: "13:00", end: "15:00", spot: "Porch", food: "Canned & boxed", amount: "4 bags", claimedBy: ME.email, claimer: ME.name, pounds: "31" }),
        row({ id: "0002", status: "Delivered", name: "Ana Ruiz", email: "ana@example.com", address: "9 Chestnut St, Ridgewood, NJ", town: "Ridgewood", miles: "0.7", date: d(-3), start: "16:00", end: "18:00", spot: "Porch", food: "Produce, Bread & baked goods", amount: "2 bags", claimedBy: "maya@demo.club", claimer: "Maya R.", pounds: "14" })
      ] };
    }
    function load() {
      if (db) return db;
      try { const s = localStorage.getItem(KEY); if (s) db = JSON.parse(s); } catch (e) { /* storage blocked */ }
      if (!db || !Array.isArray(db.rows)) db = seed();
      return db;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage blocked */ } }
    function reset() { db = null; try { localStorage.removeItem(KEY); } catch (e) { /* storage blocked */ } }
    const find = id => { const r = load().rows.find(x => x.id === String(id)); if (!r) throw new Error("We couldn't find that pickup."); return r; };
    const own = r => { if (r.claimedBy !== ME.email) throw new Error("This pickup belongs to " + (r.claimer || "someone else") + "."); };
    function view(r) {
      const mine = r.claimedBy === ME.email;
      const v = { id: r.id, status: r.status, date: r.date, start: r.start, end: r.end, town: r.town, miles: r.miles, food: r.food, amount: r.amount, fridge: r.fridge, handoff: r.handoff, claimer: r.claimer, mine: mine, pounds: r.pounds };
      if (mine) Object.assign(v, { name: r.name, address: r.address, phone: r.phone, spot: r.spot, notes: r.notes, photo: r.photo });
      return v;
    }
    function milesFor(address) {
      if (/far/i.test(address)) return 7.2;
      let h = 0; for (const c of address) h = (h * 31 + c.charCodeAt(0)) % 1000;
      return 0.4 + (h % 44) / 10;
    }
    function auth(d) { if (d.idToken !== "demo") { const e = new Error("Please sign in."); e.signin = true; throw e; } }

    const actions = {
      create(d) {
        const food = Array.isArray(d.food) ? d.food : [];
        if (!food.length) throw new Error("Pick at least one kind of food.");
        if (!d.amount) throw new Error("Tell us about how much food there is.");
        if (!d.address) throw new Error("Please add the pickup address.");
        const w = checkWindow(d.date, d.start, d.end); if (w) throw new Error(w);
        if (d.fridge && !d.handoff) throw new Error("Food that needs to stay cold can't be left outside. Choose \"Hand it to me\" instead.");
        if (!d.handoff && !d.spot) throw new Error("Tell us where you'll leave the food.");
        if (!d.name) throw new Error("Please add your name.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email || "")) throw new Error("Please add a valid email so we can send you updates.");
        if (!/\d/.test(d.address)) throw new Error("Please include the house or building number in the address.");
        const miles = milesFor(d.address);
        if (miles > C.RADIUS_MILES) throw new Error("That address is about " + miles.toFixed(1) + " miles from " + C.SCHOOL_NAME + ". We can only pick up within " + C.RADIUS_MILES + " miles.");
        const rows = load().rows;
        const id = String(rows.reduce((n, r) => Math.max(n, Number(r.id)), 0) + 1).padStart(4, "0");
        const token = Math.random().toString(36).slice(2, 12);
        const townGuess = (d.address.split(",")[1] || "Ridgewood").trim();
        rows.push({ id: id, token: token, status: "Open", name: d.name, email: d.email, phone: d.phone || "", address: d.address, town: townGuess, miles: miles.toFixed(1), date: d.date, start: d.start, end: d.end, handoff: !!d.handoff, fridge: !!d.fridge, spot: d.handoff ? "Hand to donor" : d.spot, food: food.join(", "), amount: d.amount, notes: d.notes || "", photo: d.photo ? "(photo attached)" : "", claimedBy: "", claimer: "", pounds: "" });
        save();
        return { id: id, token: token, link: "status.html?id=" + id + "&t=" + token };
      },
      status(d) {
        const r = load().rows.find(x => x.id === String(d.id) && x.token === String(d.token));
        if (!r) throw new Error("We couldn't find that pickup. Check the link in your email.");
        return { pickup: { id: r.id, status: r.status, date: r.date, start: r.start, end: r.end, food: r.food, amount: r.amount, handoff: r.handoff, spot: r.spot, claimer: (r.claimer || "").split(" ")[0], dropOff: C.DROP_OFF } };
      },
      cancel(d) {
        const r = load().rows.find(x => x.id === String(d.id) && x.token === String(d.token));
        if (!r) throw new Error("We couldn't find that pickup.");
        if (r.status !== "Open" && r.status !== "Claimed") throw new Error("This pickup can't be cancelled because it's already " + r.status.toLowerCase() + ".");
        r.status = "Cancelled"; save();
        return { status: r.status };
      },
      board(d) {
        auth(d);
        const now = Date.now();
        const rows = load().rows;
        const items = rows.filter(r => r.status === "Open" ? at(r.date, r.end).getTime() > now : ["Claimed", "Picked up", "Delivered"].indexOf(r.status) >= 0).map(view);
        const del = rows.filter(r => r.status === "Delivered");
        return { me: ME, items: items, stats: { delivered: del.length, pounds: del.reduce((n, r) => n + (Number(r.pounds) || 0), 0), mine: del.filter(r => r.claimedBy === ME.email).length } };
      },
      claim(d) {
        auth(d); const r = find(d.id);
        if (r.status !== "Open") throw new Error(r.status === "Claimed" ? "Someone already claimed this one." : "This pickup is " + r.status.toLowerCase() + ".");
        Object.assign(r, { status: "Claimed", claimedBy: ME.email, claimer: ME.name }); save();
        return { item: view(r) };
      },
      release(d) {
        auth(d); const r = find(d.id); own(r);
        if (r.status !== "Claimed") throw new Error("Only a claimed pickup can be released.");
        Object.assign(r, { status: "Open", claimedBy: "", claimer: "" }); save();
        return { item: view(r) };
      },
      pickup(d) {
        auth(d); const r = find(d.id); own(r);
        if (r.status !== "Claimed") throw new Error("This pickup is " + r.status.toLowerCase() + ".");
        r.status = "Picked up"; save();
        return { item: view(r) };
      },
      deliver(d) {
        auth(d); const r = find(d.id); own(r);
        const p = d.pounds === "" || d.pounds == null ? "" : Number(d.pounds);
        if (p !== "" && !(p >= 0 && p <= 1000)) throw new Error("Pounds should be a number between 0 and 1000.");
        if (r.status !== "Picked up" && r.status !== "Claimed") throw new Error("This pickup is " + r.status.toLowerCase() + ".");
        Object.assign(r, { status: "Delivered", pounds: p === "" ? "" : String(p) }); save();
        return { item: view(r) };
      }
    };
    function handle(action, d) {
      if (!actions[action]) throw new Error("Unknown action");
      return Object.assign({ ok: true }, actions[action](d));
    }
    return { handle: handle, reset: reset };
  })();

  return { C: C, DEMO: DEMO, esc: esc, ymd: ymd, toMin: toMin, fromMin: fromMin, fmtTime: fmtTime, fmtDay: fmtDay, windowText: windowText, checkWindow: checkWindow, at: at, call: call, toast: toast, demoBanner: demoBanner };
})();

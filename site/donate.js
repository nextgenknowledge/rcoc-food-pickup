{
  const R = window.RCOC, C = R.C;
  const FOOD = ["Canned & boxed", "Produce", "Bread & baked goods", "Dairy & eggs", "Frozen", "Prepared food", "Drinks", "Snacks"];
  const COLD = ["Dairy & eggs", "Frozen", "Prepared food"];
  const $ = id => document.getElementById(id);
  let photoData = "";

  R.demoBanner();
  document.querySelectorAll("[data-c]").forEach(el => { if (C[el.dataset.c] != null) el.textContent = C[el.dataset.c]; });

  // food chips
  $("food").innerHTML = FOOD.map((f, i) => '<label class="chip"><input type="checkbox" name="food" id="food-' + i + '" value="' + R.esc(f) + '"><span>' + R.esc(f) + "</span></label>").join("");
  $("food").addEventListener("change", e => {
    if (e.target.checked && COLD.indexOf(e.target.value) >= 0 && !$("fridge").checked) { $("fridge").checked = true; syncCold(); }
  });

  // pickup window
  const step = 30, earliest = R.toMin(C.EARLIEST), latest = R.toMin(C.LATEST), maxLen = C.MAX_WINDOW_HOURS * 60;
  const today = new Date(), maxDay = new Date();
  maxDay.setDate(maxDay.getDate() + C.MAX_DAYS_AHEAD);
  const nowMin = () => { const n = new Date(); return Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / step) * step; };
  $("date").min = R.ymd(today);
  $("date").max = R.ymd(maxDay);
  if (nowMin() > latest - 60) { const t = new Date(); t.setDate(t.getDate() + 1); $("date").value = R.ymd(t); } else $("date").value = R.ymd(today);

  function fillStart() {
    const isToday = $("date").value === R.ymd(new Date());
    const from = isToday ? Math.max(earliest, nowMin()) : earliest;
    const prev = $("start").value;
    let html = "";
    for (let m = from; m <= latest - step; m += step) html += '<option value="' + R.fromMin(m) + '">' + R.fmtTime(R.fromMin(m)) + "</option>";
    $("start").innerHTML = html || '<option value="">No times left today</option>';
    if (prev && [...$("start").options].some(o => o.value === prev)) $("start").value = prev;
    else if (!isToday) $("start").value = "10:00";
    fillEnd();
  }
  function fillEnd() {
    const s = $("start").value;
    if (!s) { $("end").innerHTML = ""; hint(); return; }
    const sm = R.toMin(s), prev = $("end").value;
    let html = "";
    for (let m = sm + step; m <= Math.min(sm + maxLen, latest); m += step) html += '<option value="' + R.fromMin(m) + '">' + R.fmtTime(R.fromMin(m)) + "</option>";
    $("end").innerHTML = html;
    const best = R.fromMin(Math.min(sm + maxLen, latest));
    $("end").value = prev && R.toMin(prev) > sm && R.toMin(prev) <= sm + maxLen ? prev : best;
    hint();
  }
  function hint() {
    const d = $("date").value, s = $("start").value, e = $("end").value;
    $("window-hint").textContent = d && s && e ? "Pickup " + R.windowText(d, s, e) + ". Windows are " + C.MAX_WINDOW_HOURS + " hours max so food isn't outside long." : "";
  }
  $("date").addEventListener("change", fillStart);
  $("start").addEventListener("change", fillEnd);
  $("end").addEventListener("change", hint);
  fillStart();

  // leave out vs hand-off
  function syncHow() {
    const hand = $("how-handoff").checked;
    $("spot-field").hidden = hand;
  }
  function syncCold() {
    const cold = $("fridge").checked;
    $("cold-note").hidden = !cold;
    $("how-leave").disabled = cold;
    if (cold) $("how-handoff").checked = true;
    syncHow();
  }
  $("how-leave").addEventListener("change", syncHow);
  $("how-handoff").addEventListener("change", syncHow);
  $("fridge").addEventListener("change", syncCold);

  // photo: shrink to 1280px JPEG before sending
  $("photo").addEventListener("change", async () => {
    const f = $("photo").files[0];
    photoData = "";
    $("photo-prev").hidden = true;
    if (!f) return;
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(f); });
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      photoData = c.toDataURL("image/jpeg", 0.8);
      $("photo-prev").querySelector("img").src = photoData;
      $("photo-prev").hidden = false;
    } catch (e) {
      $("photo").value = "";
      R.toast("That file doesn't look like a photo we can use.");
    }
  });
  $("photo-clear").addEventListener("click", () => { photoData = ""; $("photo").value = ""; $("photo-prev").hidden = true; });

  // submit
  function showError(msg, focusId) {
    $("err").textContent = msg;
    $("err").scrollIntoView({ behavior: "smooth", block: "center" });
    if (focusId) $(focusId).focus({ preventScroll: true });
  }

  $("f").addEventListener("submit", async e => {
    e.preventDefault();
    $("err").textContent = "";
    const food = [...document.querySelectorAll('input[name=food]:checked')].map(i => i.value);
    const data = {
      food: food, amount: $("amount").value.trim(), fridge: $("fridge").checked,
      address: $("address").value.trim(), date: $("date").value, start: $("start").value, end: $("end").value,
      handoff: $("how-handoff").checked, spot: $("spot").value.trim(),
      name: $("name").value.trim(), email: $("email").value.trim(), phone: $("phone").value.trim(),
      notes: $("notes").value.trim(), website: $("website").value, photo: photoData
    };
    if (!food.length) return showError("Pick at least one kind of food.", "food-0");
    if (!data.amount) return showError("Tell us about how much food there is.", "amount");
    if (!data.address) return showError("Please add the pickup address.", "address");
    const w = R.checkWindow(data.date, data.start, data.end);
    if (w) return showError(w, "date");
    if (!data.handoff && !data.spot) return showError("Tell us where you'll leave the food.", "spot");
    if (!data.name) return showError("Please add your name.", "name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return showError("Please add a valid email so we can send you updates.", "email");

    const btn = $("submit");
    btn.disabled = true; btn.textContent = "Scheduling…";
    try {
      const res = await R.call("create", data);
      done(res, data);
    } catch (err) {
      showError(err.message);
      btn.disabled = false; btn.textContent = "Schedule pickup";
    }
  });

  function done(res, d) {
    const link = res.link && /^https?:/.test(res.link) ? res.link : new URL("status.html?id=" + encodeURIComponent(res.id) + "&t=" + encodeURIComponent(res.token), location.href).href;
    $("form-panel").innerHTML =
      '<div class="ok-mark"><svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></div>' +
      "<h2>You're all set! Pickup #" + R.esc(res.id) + "</h2>" +
      "<p>We emailed the details to <b>" + R.esc(d.email) + "</b>. We'll email again when a club member claims it and when it's picked up.</p>" +
      '<dl class="sum"><dt>When</dt><dd>' + R.esc(R.windowText(d.date, d.start, d.end)) + "</dd>" +
      "<dt>Where</dt><dd>" + R.esc(d.address) + "</dd>" +
      "<dt>How</dt><dd>" + (d.handoff ? "A member will knock and take it from you" : "Left at: " + R.esc(d.spot)) + "</dd>" +
      "<dt>Food</dt><dd>" + R.esc(d.food.join(", ")) + " · " + R.esc(d.amount) + "</dd></dl>" +
      '<label class="label" for="statuslink">Your status link (check on it or cancel)</label>' +
      '<div class="linkbox"><input type="text" id="statuslink" readonly value="' + R.esc(link) + '"><button class="btn green small" type="button" id="copy">Copy</button><a class="btn ghost small" href="' + R.esc(link) + '">Open</a></div>' +
      '<p class="muted">Thank you for helping families in our community.</p>' +
      '<button class="btn ghost" type="button" id="again">Schedule another pickup</button>';
    $("copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(link); R.toast("Link copied"); }
      catch (e) { $("statuslink").select(); R.toast("Select the link and copy it"); }
    });
    $("again").addEventListener("click", () => location.reload());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

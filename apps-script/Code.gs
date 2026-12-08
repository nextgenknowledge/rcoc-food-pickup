// RCOC Food Pickup: backend for the Ridgewood Community Outreach Club.
//
// Lives in the "RCOC Food Pickup" Apps Script project and reads/writes the "RCOC Food Pickups"
// Google Sheet named by SHEET_ID. Deployed as a web app: Execute as Me, Who has access: Anyone.
// Paste the web app URL into site/config.js as API_URL. After editing this file, use
// Deploy > Manage deployments > edit > New version so the URL stays the same.
//
// The Sheet is the database:
//   Pickups  one row per donation request
//   Members  who may sign in to the member board (Email, Name, Role, Active)
//
// Run setup() once from the editor. It creates both tabs and the timed triggers.
// See README.md for the full setup steps.

const CONFIG = {
  // The "RCOC Food Pickups" Sheet (the long ID in its URL). Empty = the Sheet this script is attached to.
  SHEET_ID: "1gx4BtRyn6b8hgWVfbaO3tNsG35C2RLyEppUGhb1EQEM",
  CLUB_NAME: "Ridgewood Community Outreach Club",
  SCHOOL_NAME: "Ridgewood High School",
  SCHOOL_ADDRESS: "627 E Ridgewood Ave, Ridgewood, NJ 07450", // center of the 5-mile pickup area
  RADIUS_MILES: 5,
  DROP_OFF: "Families for Families in Wyckoff",
  SITE_URL: "https://nextgenknowledge.github.io/rcoc-food-pickup/", // where the site is hosted, ending in "/"
  GOOGLE_CLIENT_ID: "688603026964-u5tqvj3mnli361andk0rmenuoo8oh8hp.apps.googleusercontent.com", // OAuth client ID for member sign-in (same value as in site/config.js)
  EXTRA_ALERT_EMAILS: [], // anyone besides officers who should get new-request alerts and the digest
  EARLIEST: "08:00",
  LATEST: "19:00",
  MAX_WINDOW_HOURS: 2,
  MAX_DAYS_AHEAD: 14,
  KEEP_ADDRESS_DAYS: 30,
  PHOTO_FOLDER: "RCOC Pickup Photos",
  MAX_PHOTO_BYTES: 3 * 1024 * 1024
};

const PICKUP_HEADERS = ["ID", "Token", "Submitted", "Status", "Name", "Email", "Phone", "Address", "Town", "Miles",
  "Lat", "Lng", "Date", "Start", "End", "Handoff", "Spot", "Food", "Amount", "Needs fridge", "Notes", "Photo",
  "Claimed by", "Claimer", "Claimed at", "Picked up at", "Delivered at", "Pounds", "Reminded", "Updated"];
const MEMBER_HEADERS = ["Email", "Name", "Role", "Active"];
const FOOD_TYPES = ["Canned & boxed", "Produce", "Bread & baked goods", "Dairy & eggs", "Frozen", "Prepared food", "Drinks", "Snacks"];
const S = { OPEN: "Open", CLAIMED: "Claimed", PICKED: "Picked up", DELIVERED: "Delivered", CANCELLED: "Cancelled", EXPIRED: "Expired" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class UserError extends Error {}
function fail_(msg) { throw new UserError(msg); }

// ---------- web app ----------

function doGet() {
  return json_({ ok: true, service: "RCOC Food Pickup" });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "Bad request" }); }
  const actions = {
    create: create_, status: status_, cancel: cancel_,
    board: board_, claim: claim_, release: release_, pickup: pickup_, deliver: deliver_
  };
  const fn = actions[body.action];
  if (!fn) return json_({ ok: false, error: "Unknown action" });
  try {
    return json_(Object.assign({ ok: true }, fn(body)));
  } catch (err) {
    if (err instanceof UserError) return json_({ ok: false, error: err.message });
    console.error(err && err.stack || err);
    return json_({ ok: false, error: "Something went wrong on our end. Please try again." });
  }
}

// ---------- donor actions ----------

function create_(b) {
  if (b.website) return { id: "0000", token: "", link: "" }; // spam bot filled the hidden field

  const name = clean_(b.name, 80);
  const email = clean_(b.email, 120).toLowerCase();
  const phone = clean_(b.phone, 30);
  const address = clean_(b.address, 200);
  const spot = clean_(b.spot, 160);
  const amount = clean_(b.amount, 80);
  const notes = clean_(b.notes, 500);
  const food = (Array.isArray(b.food) ? b.food : []).filter(f => FOOD_TYPES.indexOf(f) >= 0);
  const handoff = !!b.handoff;
  const fridge = !!b.fridge;

  if (!food.length) fail_("Pick at least one kind of food.");
  if (!amount) fail_("Tell us about how much food there is.");
  if (!address) fail_("Please add the pickup address.");
  const windowError = checkWindow_(b.date, b.start, b.end);
  if (windowError) fail_(windowError);
  if (fridge && !handoff) fail_("Food that needs to stay cold can't be left outside. Choose \"Hand it to me\" instead.");
  if (!handoff && !spot) fail_("Tell us where you'll leave the food.");
  if (!name) fail_("Please add your name.");
  if (!EMAIL_RE.test(email)) fail_("Please add a valid email so we can send you updates.");

  const geo = geocode_(address);
  const miles = haversine_(schoolLocation_(), geo);
  if (miles > CONFIG.RADIUS_MILES) {
    fail_("That address is about " + miles.toFixed(1) + " miles from " + CONFIG.SCHOOL_NAME +
      ". We can only pick up within " + CONFIG.RADIUS_MILES + " miles.");
  }
  const photo = b.photo ? savePhoto_(b.photo, name) : "";

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let row;
  try {
    const t = table_("Pickups");
    const now = stamp_(new Date());
    row = {
      ID: nextId_(t), Token: Utilities.getUuid().replace(/-/g, ""), Submitted: now, Status: S.OPEN,
      Name: name, Email: email, Phone: phone, Address: geo.formatted || address, Town: geo.town,
      Miles: miles.toFixed(1), Lat: String(geo.lat), Lng: String(geo.lng),
      Date: b.date, Start: b.start, End: b.end, Handoff: handoff ? "Yes" : "No",
      Spot: handoff ? "Hand to donor" : spot, Food: food.join(", "), Amount: amount,
      "Needs fridge": fridge ? "Yes" : "No", Notes: notes, Photo: photo, Updated: now
    };
    writeRow_(t, t.sheet.getLastRow() + 1, row);
  } finally {
    lock.releaseLock();
  }

  const link = statusLink_(row);
  mail_(email, "Pickup #" + row.ID + " is scheduled",
    "Hi " + name + ",\n\nThanks for donating! Your pickup is scheduled for " + windowText_(row) + ".\n\n" +
    (handoff ? "A club member will knock and take the food from you." : "Please leave the food here: " + row.Spot) + "\n\n" +
    "We'll email you when a member claims it and again when it's picked up. Check on it or cancel here:\n" + link + "\n\n" +
    "Everything we collect goes to " + CONFIG.DROP_OFF + ".\n\n" + CONFIG.CLUB_NAME);
  mail_(alertList_(), "New pickup #" + row.ID + ": " + row.Town + ", " + windowText_(row),
    row.Food + " (" + row.Amount + ")\n" + row.Town + ", " + row.Miles + " mi from school\n" +
    windowText_(row) + "\n\nClaim it on the member board: " + CONFIG.SITE_URL + "board.html");

  return { id: row.ID, token: row.Token, link: link };
}

function status_(b) {
  const r = donorRow_(b);
  return {
    pickup: {
      id: r.ID, status: r.Status, date: r.Date, start: r.Start, end: r.End, food: r.Food, amount: r.Amount,
      handoff: r.Handoff === "Yes", spot: r.Spot, claimer: firstName_(r.Claimer), dropOff: CONFIG.DROP_OFF,
      claimedAt: r["Claimed at"], pickedAt: r["Picked up at"], deliveredAt: r["Delivered at"]
    }
  };
}

function cancel_(b) {
  return withLock_(() => {
    const t = table_("Pickups");
    const r = donorRow_(b, t);
    if (r.Status !== S.OPEN && r.Status !== S.CLAIMED) fail_("This pickup can't be cancelled because it's already " + r.Status.toLowerCase() + ".");
    const claimer = r["Claimed by"];
    update_(t, r, { Status: S.CANCELLED });
    if (claimer) mail_(claimer, "Pickup #" + r.ID + " was cancelled", "The donor cancelled pickup #" + r.ID + " (" + windowText_(r) + "). No need to go.\n\n" + CONFIG.CLUB_NAME);
    return { status: S.CANCELLED };
  });
}

// ---------- member actions ----------

function board_(b) {
  const m = member_(b.idToken);
  const rows = table_("Pickups").rows;
  const now = Date.now();
  const recent = now - 14 * 864e5;
  const items = rows.filter(r => {
    if (r.Status === S.OPEN) return windowEnd_(r) > now;
    if (r.Status === S.CLAIMED || r.Status === S.PICKED) return true;
    if (r.Status === S.DELIVERED) return r["Claimed by"] === m.email || parseStamp_(r.Updated) > recent;
    return false;
  }).map(r => view_(r, m));
  const delivered = rows.filter(r => r.Status === S.DELIVERED);
  const pounds = delivered.reduce((n, r) => n + (Number(r.Pounds) || 0), 0);
  return {
    me: { email: m.email, name: m.name, role: m.role },
    items: items,
    stats: { delivered: delivered.length, pounds: Math.round(pounds), mine: delivered.filter(r => r["Claimed by"] === m.email).length }
  };
}

function claim_(b) {
  const m = member_(b.idToken);
  const r = withLock_(() => {
    const t = table_("Pickups");
    const r = findRow_(t, b.id);
    if (r.Status !== S.OPEN) fail_(r.Status === S.CLAIMED ? "Someone already claimed this one." : "This pickup is " + r.Status.toLowerCase() + ".");
    if (windowEnd_(r) < Date.now()) fail_("This pickup window has already passed.");
    update_(t, r, { Status: S.CLAIMED, "Claimed by": m.email, Claimer: m.name, "Claimed at": stamp_(new Date()), Reminded: "" });
    return r;
  });
  mail_(r.Email, "A club member is coming for pickup #" + r.ID,
    "Hi " + r.Name + ",\n\n" + firstName_(m.name) + " from the " + CONFIG.CLUB_NAME + " will pick up your donation " + windowText_(r) + ".\n\n" +
    "Need to change something? " + statusLink_(r) + "\n\n" + CONFIG.CLUB_NAME);
  return { item: view_(r, m) };
}

function release_(b) {
  const m = member_(b.idToken);
  const r = withLock_(() => {
    const t = table_("Pickups");
    const r = findRow_(t, b.id);
    mustOwn_(r, m);
    if (r.Status !== S.CLAIMED) fail_("Only a claimed pickup can be released.");
    update_(t, r, { Status: S.OPEN, "Claimed by": "", Claimer: "", "Claimed at": "", Reminded: "" });
    return r;
  });
  mail_(alertList_(), "Pickup #" + r.ID + " needs a new member", m.name + " can't make pickup #" + r.ID + " (" + r.Town + ", " + windowText_(r) + "). It's back on the board: " + CONFIG.SITE_URL + "board.html");
  return { item: view_(r, m) };
}

function pickup_(b) {
  const m = member_(b.idToken);
  const r = withLock_(() => {
    const t = table_("Pickups");
    const r = findRow_(t, b.id);
    mustOwn_(r, m);
    if (r.Status !== S.CLAIMED) fail_("This pickup is " + r.Status.toLowerCase() + ".");
    update_(t, r, { Status: S.PICKED, "Picked up at": stamp_(new Date()) });
    return r;
  });
  mail_(r.Email, "We picked up your donation (#" + r.ID + ")",
    "Hi " + r.Name + ",\n\nWe've got your donation and we're taking it to " + CONFIG.DROP_OFF + ". Thank you!\n\n" + CONFIG.CLUB_NAME);
  return { item: view_(r, m) };
}

function deliver_(b) {
  const m = member_(b.idToken);
  const pounds = b.pounds === "" || b.pounds == null ? "" : Number(b.pounds);
  if (pounds !== "" && !(pounds >= 0 && pounds <= 1000)) fail_("Pounds should be a number between 0 and 1000.");
  const r = withLock_(() => {
    const t = table_("Pickups");
    const r = findRow_(t, b.id);
    mustOwn_(r, m);
    if (r.Status !== S.PICKED && r.Status !== S.CLAIMED) fail_("This pickup is " + r.Status.toLowerCase() + ".");
    const now = stamp_(new Date());
    update_(t, r, { Status: S.DELIVERED, "Picked up at": r["Picked up at"] || now, "Delivered at": now, Pounds: pounds === "" ? "" : String(pounds) });
    return r;
  });
  mail_(r.Email, "Your donation reached " + CONFIG.DROP_OFF,
    "Hi " + r.Name + ",\n\nYour donation (#" + r.ID + ") was dropped off at " + CONFIG.DROP_OFF + " and will go to families nearby. Thank you for helping out!\n\n" + CONFIG.CLUB_NAME);
  return { item: view_(r, m) };
}

// What a member sees. Name, address, phone, spot, notes and photo only for the member who
// claimed it, and for officers.
function view_(r, m) {
  const mine = r["Claimed by"] === m.email;
  const full = mine || m.role === "officer";
  const v = {
    id: r.ID, status: r.Status, date: r.Date, start: r.Start, end: r.End, town: r.Town, miles: r.Miles,
    food: r.Food, amount: r.Amount, fridge: r["Needs fridge"] === "Yes", handoff: r.Handoff === "Yes",
    claimer: r.Claimer, mine: mine, pounds: r.Pounds
  };
  if (full && r.Status !== S.OPEN || mine) {
    Object.assign(v, { name: r.Name, address: r.Address, phone: r.Phone, spot: r.Spot, notes: r.Notes, photo: r.Photo });
  }
  return v;
}

function mustOwn_(r, m) {
  if (r["Claimed by"] !== m.email && m.role !== "officer") fail_("This pickup belongs to " + (r.Claimer || "someone else") + ".");
}

// ---------- sign-in ----------

function member_(idToken) {
  if (!CONFIG.GOOGLE_CLIENT_ID) fail_("Member sign-in isn't set up yet. An officer needs to add GOOGLE_CLIENT_ID.");
  if (!idToken) fail_("Please sign in.");
  const cache = CacheService.getScriptCache();
  const key = "tok_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  let email = cache.get(key);
  if (!email) {
    const res = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) fail_("SIGNIN: Your sign-in expired. Please sign in again.");
    const t = JSON.parse(res.getContentText());
    if (t.aud !== CONFIG.GOOGLE_CLIENT_ID || String(t.email_verified) !== "true" || Number(t.exp) * 1000 < Date.now()) {
      fail_("SIGNIN: Your sign-in expired. Please sign in again.");
    }
    email = String(t.email).toLowerCase();
    cache.put(key, email, 300);
  }
  const m = members_().find(x => x.email === email);
  if (!m) fail_("SIGNIN: " + email + " isn't on the RCOC member list. Ask an officer to add you.");
  return m;
}

function members_() {
  return table_("Members").rows
    .filter(r => r.Email && String(r.Active || "yes").toLowerCase() !== "no")
    .map(r => ({ email: String(r.Email).trim().toLowerCase(), name: String(r.Name || r.Email).trim(), role: String(r.Role || "member").trim().toLowerCase() }));
}

function alertList_() {
  const list = members_().filter(m => m.role === "officer").map(m => m.email).concat(CONFIG.EXTRA_ALERT_EMAILS);
  return list.filter((e, i) => e && list.indexOf(e) === i).join(",");
}

// ---------- timed jobs (triggers made by setup) ----------

// Every hour: remind members an hour before their window, expire missed pickups,
// and clear donor contact details 30 days after a pickup is finished.
function hourly() {
  withLock_(() => {
    const t = table_("Pickups");
    const now = Date.now();
    const purgeBefore = now - CONFIG.KEEP_ADDRESS_DAYS * 864e5;
    t.rows.forEach(r => {
      const start = windowStart_(r), end = windowEnd_(r);
      if (r.Status === S.OPEN && end < now) {
        update_(t, r, { Status: S.EXPIRED });
        mail_(r.Email, "Sorry, we missed pickup #" + r.ID,
          "Hi " + r.Name + ",\n\nNo club member was free for your pickup window (" + windowText_(r) + "), so please bring the food inside. " +
          "We're sorry! You can schedule another pickup any time: " + CONFIG.SITE_URL + "\n\n" + CONFIG.CLUB_NAME);
      } else if (r.Status === S.CLAIMED && !r.Reminded && start - now <= 75 * 60000 && end > now) {
        update_(t, r, { Reminded: stamp_(new Date()) });
        mail_(r["Claimed by"], "Reminder: pickup #" + r.ID + " " + windowText_(r),
          "Pickup #" + r.ID + "\n" + r.Address + "\n" + (r.Handoff === "Yes" ? "Hand-off in person" : "Left at: " + r.Spot) + "\n" +
          r.Food + " (" + r.Amount + ")\n\nGo with a buddy, don't go inside, and mark it Picked up on the board: " + CONFIG.SITE_URL + "board.html");
      } else if ([S.DELIVERED, S.CANCELLED, S.EXPIRED].indexOf(r.Status) >= 0 && r.Address && parseStamp_(r.Updated) < purgeBefore) {
        update_(t, r, { Address: "", Phone: "", Lat: "", Lng: "", Spot: "", Notes: "", Photo: "", Email: "" });
      }
    });
  });
}

// Every morning at 7: today's pickups, plus anything in the next 3 days nobody has claimed.
function digest() {
  const rows = table_("Pickups").rows;
  const today = ymd_(new Date());
  const soon = ymd_(new Date(Date.now() + 3 * 864e5));
  const todays = rows.filter(r => r.Date === today && [S.OPEN, S.CLAIMED, S.PICKED].indexOf(r.Status) >= 0);
  const unclaimed = rows.filter(r => r.Status === S.OPEN && r.Date > today && r.Date <= soon);
  if (!todays.length && !unclaimed.length) return;
  const line = r => "#" + r.ID + "  " + fmtTime_(r.Start) + "-" + fmtTime_(r.End) + "  " + r.Town + "  " + r.Food + "  " +
    (r.Status === S.OPEN ? "NOT CLAIMED" : r.Status + " by " + r.Claimer);
  mail_(alertList_(), "RCOC pickups today: " + todays.length + (unclaimed.length ? ", " + unclaimed.length + " unclaimed soon" : ""),
    "Today\n" + (todays.map(line).join("\n") || "None") + "\n\nUnclaimed in the next 3 days\n" + (unclaimed.map(r => r.Date + "  " + line(r)).join("\n") || "None") +
    "\n\nBoard: " + CONFIG.SITE_URL + "board.html");
}

// ---------- one-time setup ----------

function setup() {
  const ss = book_();
  [["Pickups", PICKUP_HEADERS], ["Members", MEMBER_HEADERS]].forEach(([name, headers]) => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
      sh.setFrozenRows(1);
      sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat("@");
    }
  });
  const members = ss.getSheetByName("Members");
  const me = Session.getEffectiveUser().getEmail();
  if (members.getLastRow() === 1 && me) members.appendRow([me, "Club officer", "officer", "yes"]);

  ScriptApp.getProjectTriggers().forEach(t => {
    if (["hourly", "digest"].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("hourly").timeBased().everyHours(1).create();
  ScriptApp.newTrigger("digest").timeBased().atHour(7).everyDays(1).create();

  const school = schoolLocation_();
  console.log("Setup done. School found at " + school.lat + ", " + school.lng + ". Add members to the Members tab next.");
}

// ---------- sheet helpers ----------

function book_() {
  return CONFIG.SHEET_ID ? SpreadsheetApp.openById(CONFIG.SHEET_ID) : SpreadsheetApp.getActive();
}

function table_(name) {
  const sheet = book_().getSheetByName(name);
  if (!sheet) fail_("The " + name + " tab is missing. Run setup() first.");
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0];
  const rows = values.slice(1).map((v, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => o[h] = v[j]);
    return o;
  });
  return { sheet: sheet, headers: headers, rows: rows };
}

function writeRow_(t, rowNum, obj) {
  if (rowNum > t.sheet.getMaxRows()) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), 50);
  const range = t.sheet.getRange(rowNum, 1, 1, t.headers.length);
  range.setNumberFormat("@");
  range.setValues([t.headers.map(h => safe_(obj[h]))]);
}

function update_(t, r, patch) {
  Object.assign(r, patch, { Updated: stamp_(new Date()) });
  writeRow_(t, r._row, r);
}

function findRow_(t, id) {
  const r = t.rows.find(x => x.ID === String(id));
  if (!r) fail_("We couldn't find that pickup.");
  return r;
}

function donorRow_(b, t) {
  const r = (t || table_("Pickups")).rows.find(x => x.ID === String(b.id) && x.Token && x.Token === String(b.token));
  if (!r) fail_("We couldn't find that pickup. Check the link in your email.");
  return r;
}

function nextId_(t) {
  const max = t.rows.reduce((n, r) => Math.max(n, Number(r.ID) || 0), 0);
  return String(max + 1).padStart(4, "0");
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------- maps ----------

function geocode_(address) {
  const res = Maps.newGeocoder().setRegion("us").geocode(address);
  if (res.status !== "OK" || !res.results.length) fail_("We couldn't find that address. Check the street, town and ZIP code.");
  const g = res.results[0];
  const part = type => ((g.address_components || []).find(c => c.types.indexOf(type) >= 0) || {}).long_name || "";
  if (!part("street_number") && g.types.indexOf("premise") < 0) fail_("Please include the house or building number in the address.");
  return {
    lat: g.geometry.location.lat, lng: g.geometry.location.lng, formatted: g.formatted_address,
    town: part("locality") || part("administrative_area_level_3") || part("sublocality") || part("postal_code")
  };
}

function schoolLocation_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty("SCHOOL_LOC");
  if (saved) {
    const s = JSON.parse(saved);
    if (s.address === CONFIG.SCHOOL_ADDRESS) return s;
  }
  const g = geocode_(CONFIG.SCHOOL_ADDRESS);
  const s = { address: CONFIG.SCHOOL_ADDRESS, lat: g.lat, lng: g.lng };
  props.setProperty("SCHOOL_LOC", JSON.stringify(s));
  return s;
}

function haversine_(a, b) {
  const rad = d => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

// ---------- photos ----------

function savePhoto_(dataUrl, name) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) fail_("The photo must be a JPEG, PNG or WebP image.");
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > CONFIG.MAX_PHOTO_BYTES) fail_("That photo is too large. Try a smaller one.");
  const folders = DriveApp.getFoldersByName(CONFIG.PHOTO_FOLDER);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(CONFIG.PHOTO_FOLDER);
  const file = folder.createFile(Utilities.newBlob(bytes, "image/" + m[1], stamp_(new Date()) + " " + clean_(name, 40) + "." + m[1]));
  // Members who claim the pickup open this link. Only they and officers ever see it.
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* domain may block link sharing */ }
  return file.getUrl();
}

// ---------- small helpers ----------

function checkWindow_(date, start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return "Pick a pickup day.";
  if (!/^\d{2}:\d{2}$/.test(start || "") || !/^\d{2}:\d{2}$/.test(end || "")) return "Pick a pickup window.";
  const s = toMin_(start), e = toMin_(end);
  if (e <= s) return "The window has to end after it starts.";
  if (e - s < 30) return "Give us at least 30 minutes.";
  if (e - s > CONFIG.MAX_WINDOW_HOURS * 60) return "Keep the window to " + CONFIG.MAX_WINDOW_HOURS + " hours or less so food isn't outside for long.";
  if (s < toMin_(CONFIG.EARLIEST) || e > toMin_(CONFIG.LATEST)) return "Pickups run between " + fmtTime_(CONFIG.EARLIEST) + " and " + fmtTime_(CONFIG.LATEST) + ".";
  if (toDate_(date, end).getTime() < Date.now() + 30 * 60000) return "That window has already passed or is about to. Pick a later time.";
  const max = new Date(); max.setHours(0, 0, 0, 0); max.setDate(max.getDate() + CONFIG.MAX_DAYS_AHEAD);
  if (toDate_(date, "00:00") > max) return "You can book up to " + CONFIG.MAX_DAYS_AHEAD + " days ahead.";
  return "";
}

function toMin_(t) { const p = t.split(":"); return Number(p[0]) * 60 + Number(p[1]); }
function toDate_(date, time) { const d = date.split("-").map(Number), t = time.split(":").map(Number); return new Date(d[0], d[1] - 1, d[2], t[0], t[1]); }
function windowStart_(r) { return /^\d{4}-/.test(r.Date) ? toDate_(r.Date, r.Start).getTime() : 0; }
function windowEnd_(r) { return /^\d{4}-/.test(r.Date) ? toDate_(r.Date, r.End).getTime() : 0; }
function fmtTime_(t) { let p = t.split(":").map(Number), h = p[0] % 12 || 12; return h + (p[1] ? ":" + String(p[1]).padStart(2, "0") : "") + (p[0] >= 12 ? " pm" : " am"); }
function windowText_(r) { return Utilities.formatDate(toDate_(r.Date, "12:00"), Session.getScriptTimeZone(), "EEE, MMM d") + ", " + fmtTime_(r.Start) + " to " + fmtTime_(r.End); }
function ymd_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd"); }
function stamp_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm"); }
function parseStamp_(s) { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; }
function statusLink_(r) { return CONFIG.SITE_URL + "status.html?id=" + r.ID + "&t=" + r.Token; }
function firstName_(n) { return String(n || "").trim().split(/\s+/)[0]; }
function clean_(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max); }
function safe_(v) { const s = v == null ? "" : String(v); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function mail_(to, subject, body) {
  if (!to) return;
  try { MailApp.sendEmail({ to: to, subject: subject, body: body, name: CONFIG.CLUB_NAME }); }
  catch (e) { console.error("Email to " + to + " failed: " + e); }
}

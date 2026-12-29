// 1) Paste your two values from Supabase (never the secret / service_role key)
const SUPABASE_URL = "https://praqbibcekvzicwamzzm.supabase.co";
const SUPABASE_KEY = "sb_publishable_2ugOM4_JWAUcgJ_o8c2-PQ_ZzIz3_kF";

// Links in Supabase emails come back with their result after the "#". Read it before the client clears it.
const link = new URLSearchParams(location.hash.slice(1));
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const CAMPUS_TZ = "Asia/Kolkata"; // openings close at the end of the day here; keep the same as campus_today() in the database
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
let me = null, S = {}, page = "Dashboard";
let mode = sessionStorage.getItem("mode") || "student";
const MODES = { student: "Student", club: "Club Admin", admin: "Super Admin" };
const VIEWS = {
  student: ["Dashboard", "Clubs", "Events", "Workshops", "Saved", "Opportunities", "Notifications", "Lost & Found", "My Profile"],
  club: ["My Club", "Clubs", "Events", "Workshops", "My Profile"],
  admin: ["Admin", "Clubs", "Events", "Lost & Found"]
};

function toast(msg) {
  const t = document.createElement("div");
  t.textContent = msg;
  t.style.cssText = "position:fixed;bottom:20px;right:20px;background:#111827;color:#fff;padding:12px 16px;border-radius:12px;z-index:50;max-width:90vw";
  document.body.append(t); setTimeout(() => t.remove(), 3500);
}
async function run(query, ok) {
  const { error } = await query;
  if (error) return toast(error.message);
  if (ok) toast(ok);
  await refresh();
}

/* ---------- auth ---------- */
const landing = body => { $("app").innerHTML = `<div class="landing"><div class="panel" style="width:min(420px,100%)">
  <div class="brand"><div class="logo">C</div>CampusHub</div>${body}</div></div>`; };
const notice = msg => msg ? `<p class="muted" role="status" style="margin:0 0 14px">${esc(msg)}</p>` : "";

function authScreen(msg) {
  landing(`${notice(msg)}<form id="auth" class="list">
    <div class="field"><label>Log in as</label><select name="mode">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${k === mode ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="field"><label>Full name (sign up only)</label><input name="full_name"></div>
    <div class="field"><label>Email</label><input name="email" type="email" required></div>
    <div class="field"><label>Password</label><input name="password" type="password" minlength="6" required></div>
    <button class="btn" value="in">Log in</button><button class="btn ghost" value="up">Create account</button>
    <button class="btn ghost" type="button" id="forgot">Forgot password?</button>
  </form>`);
  $("forgot").onclick = () => forgotScreen($("auth").elements.email.value);
  $("auth").onsubmit = async e => {
    e.preventDefault();
    const { full_name, email, password, mode: chosen } = Object.fromEntries(new FormData(e.target));
    mode = chosen; sessionStorage.setItem("mode", mode);
    const up = e.submitter?.value === "up";
    const { data, error } = up
      ? await db.auth.signUp({ email, password, options: { data: { full_name } } })
      : await db.auth.signInWithPassword({ email, password });
    if (error) return toast(error.message);
    if (!data.session) return toast("Check your email to confirm, then log in.");
    start(data.session.user);
  };
}
async function start(user) { me = { id: user.id }; S = {}; page = VIEWS[mode][0]; await refresh(); }

async function logout(msg) {
  sessionStorage.removeItem("recovering");
  const { error } = await db.auth.signOut();
  // If the server can't be reached, signOut keeps the session, so drop it from this browser ourselves.
  if (error) localStorage.removeItem(db.auth.storageKey);
  authScreen(msg);
}

function forgotScreen(email = "") {
  landing(`<h3>Reset your password</h3>
  <p class="muted">Enter your account email and we'll send you a link to set a new password.</p>
  <form id="forgotForm" class="list">
    <div class="field"><label for="forgotEmail">Email</label><input id="forgotEmail" name="email" type="email" autocomplete="email" value="${esc(email)}" required></div>
    <button class="btn">Send reset link</button><button class="btn ghost" type="button" id="back">Back to log in</button>
  </form>`);
  $("back").onclick = () => authScreen();
  $("forgotForm").onsubmit = async e => {
    e.preventDefault();
    const send = e.submitter || e.target.querySelector(".btn");
    send.disabled = true;
    // This address must be listed under Redirect URLs in Supabase (see README).
    const redirectTo = location.origin + location.pathname.replace(/index\.html$/, "");
    const { error } = await db.auth.resetPasswordForEmail(e.target.elements.email.value, { redirectTo });
    send.disabled = false;
    if (error) return toast(error.message);
    authScreen("If that email has an account, a reset link is on its way. Check your spam folder too.");
  };
}

function newPasswordScreen(user) {
  landing(`<h3>Set a new password</h3><p class="muted">For ${esc(user.email)}</p>
  <form id="newPassword" class="list">
    <div class="field"><label for="pw1">New password</label><input id="pw1" name="password" type="password" minlength="6" autocomplete="new-password" required></div>
    <div class="field"><label for="pw2">Repeat new password</label><input id="pw2" name="repeat" type="password" minlength="6" autocomplete="new-password" required></div>
    <button class="btn">Save password</button><button class="btn ghost" type="button" id="cancel">Cancel</button>
  </form>`);
  $("cancel").onclick = () => logout();
  $("newPassword").onsubmit = async e => {
    e.preventDefault();
    const { password, repeat } = Object.fromEntries(new FormData(e.target));
    if (password !== repeat) return toast("The two passwords don't match.");
    const save = e.submitter || e.target.querySelector(".btn");
    save.disabled = true;
    const { error } = await db.auth.updateUser({ password });
    save.disabled = false;
    if (error) return toast(error.message);
    sessionStorage.removeItem("recovering");
    toast("Password updated");
    start(user);
  };
}

function errorScreen(message, retry) {
  landing(`<h3>We couldn't load CampusHub</h3>
  <p class="muted" role="alert">Check your connection and try again. If it keeps happening, log out and back in.</p>
  <p class="small muted">Details: ${esc(message)}</p>
  <div class="list"><button class="btn" id="retry">Try again</button><button class="btn ghost" id="errorLogout">Log out</button></div>`);
  const busy = (id, label, fn) => $(id).onclick = () => {
    $("retry").disabled = $("errorLogout").disabled = true;
    $(id).textContent = label;
    fn();
  };
  busy("retry", "Trying again…", retry);
  busy("errorLogout", "Logging out…", () => logout());
}

async function refresh() {
  const q = (t, s = "*") => db.from(t).select(s);
  const res = await Promise.all([
    q("profiles").eq("id", me.id).single(), q("clubs").order("name"),
    q("events", "*, clubs(name)").order("starts_at"), q("follows"),
    q("registrations", "*, profiles(full_name)"), q("saved_events"),
    q("announcements", "*, clubs(name)").order("created_at", { ascending: false }),
    q("recruitments", "*, clubs(name)"), q("applications", "*, profiles(full_name)"),
    q("lost_items").eq("resolved", false).order("created_at", { ascending: false })]);
  const bad = res.find(r => r.error);
  // Keep the current page if there is one; on first load there is nothing behind the message.
  if (bad) return S.profile ? toast(bad.error.message) : errorScreen(bad.error.message, refresh);
  const keys = ["profile", "clubs", "events", "follows", "regs", "saved", "news", "jobs", "apps", "lost"];
  S = Object.fromEntries(keys.map((k, i) => [k, res[i].data]));
  if (mode === "admin" && S.profile.role !== "super_admin") {
    return logout("This account is not a super admin.");
  }
  render();
}

/* ---------- UI helpers ---------- */
const btn = (label, act, id, cls = "") => `<button class="btn small ${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
const head = t => `<div class="welcome"><h2>${t}</h2></div>`;
const grid = (items, empty) => items.length ? `<div class="grid club-grid">${items.join("")}</div>` : `<div class="empty">${empty}</div>`;
const card = (title, sub, actions = "") => `<div class="card"><div class="title">${title}</div><div class="small muted" style="margin:8px 0 12px">${sub}</div>${actions}</div>`;
const form = (name, title, fields, button) => `<div class="panel" style="margin-bottom:16px"><h3>${title}</h3><form data-form="${name}" class="formgrid" style="margin-top:12px">${fields.map(([n, label, type = "text", val = ""]) => `<div class="field"><label>${label}</label>${type.includes("|") ? `<select name="${n}">${type.split("|").map(o => `<option>${o}</option>`).join("")}</select>` : `<input name="${n}" type="${type}" value="${esc(val)}" ${["title", "name", "starts_at"].includes(n) ? "required" : ""}>`}</div>`).join("")}<div class="field full"><button class="btn">${button}</button></div></form></div>`;
const when = d => new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function eventCard(e) {
  const mine = S.regs.some(r => r.event_id === e.id && r.user_id === me.id);
  const saved = S.saved.some(s => s.event_id === e.id);
  return card(esc(e.title), `${esc(e.clubs?.name)} · ${when(e.starts_at)}<br>${esc(e.venue)} · ${e.reg_count}/${e.capacity} registered<br>${esc(e.description)}`,
    btn(mine ? "Cancel registration" : "Register", mine ? "unregister" : "register", e.id, mine ? "ghost" : "") + " " + btn(saved ? "♥ Saved" : "♡ Save", saved ? "unsave" : "save", e.id, "ghost"));
}
const closed = j => !!j.closes_on && j.closes_on < new Date().toLocaleDateString("en-CA", { timeZone: CAMPUS_TZ });
const full = j => j.spots !== null && j.accepted_count >= j.spots;
const jobInfo = j => `${j.kind} · ${j.spots === null ? "no spot limit" : `${j.accepted_count ?? 0}/${j.spots} spots filled`} · ${closed(j) ? "closed" : "closes"} ${j.closes_on ?? "TBA"}`;
const live = () => S.events.filter(e => e.status === "approved" && new Date(e.starts_at) > new Date());

/* ---------- pages ---------- */
const pages = {
  Dashboard: () => head(`Hi, ${esc(S.profile.full_name)} 👋`) + `<div class="grid stats">${[["Clubs followed", S.follows.length], ["My registrations", S.regs.filter(r => r.user_id === me.id).length], ["Upcoming events", live().length]].map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join("")}</div><br>` + grid(live().slice(0, 6).map(eventCard), "No upcoming events yet."),
  Clubs: () => head("Clubs") + grid(S.clubs.filter(c => c.status === "approved").map(c => {
    const f = S.follows.some(x => x.club_id === c.id);
    return card(`${esc(c.icon)} ${esc(c.name)}`, `${esc(c.description)}<br>${c.followers_count} followers`, btn(f ? "Unfollow" : "Follow", f ? "unfollow" : "follow", c.id, f ? "ghost" : ""));
  }), "No approved clubs yet."),
  Events: () => head("Events") + grid(live().filter(e => e.kind === "event").map(eventCard), "No events yet."),
  Workshops: () => head("Workshops") + grid(live().filter(e => e.kind === "workshop").map(eventCard), "No workshops yet."),
  Saved: () => head("Saved") + grid(S.events.filter(e => S.saved.some(s => s.event_id === e.id)).map(eventCard), "Nothing saved yet."),
  Opportunities: () => head("Recruitment & volunteering") + grid(S.jobs.map(j => {
    const a = S.apps.find(x => x.recruitment_id === j.id && x.user_id === me.id);
    return card(esc(j.title), `${esc(j.clubs?.name)} · ${jobInfo(j)}<br>${esc(j.description)}`, a ? `<span class="badge purple">${a.status}</span>` : closed(j) ? `<span class="badge red">closed</span>` : full(j) ? `<span class="badge orange">full</span>` : btn("Apply", "apply", j.id));
  }), "No openings yet."),
  Notifications: () => head("Notifications") + grid(S.news.filter(n => S.follows.some(f => f.club_id === n.club_id)).map(n => card(esc(n.title), `${esc(n.clubs?.name)} · ${when(n.created_at)}<br>${esc(n.body)}`)), "Follow clubs to see their announcements."),
  "Lost & Found": () => head("Lost & Found") + form("lost", "Report an item", [["title", "Item"], ["location", "Where"], ["contact", "Contact (visible to all users)"]], "Post") + grid(S.lost.map(l => card(esc(l.title), `${esc(l.location)}<br>Contact: ${esc(l.contact)}`, l.reporter_id === me.id || S.profile.role === "super_admin" ? btn("Mark resolved", "resolve", l.id) : "")), "Nothing reported."),
  "My Profile": () => head("My Profile") + form("profile", "About you", ["full_name", "department", "year", "skills", "interests", "achievements"].map(k => [k, k.replace("_", " "), "text", S.profile[k] ?? ""]), "Save changes"),
  "My Club": () => {
    const c = S.clubs.find(x => x.owner_id === me.id);
    if (!c) return head("Start a club") + form("club", "Request a new club", [["name", "Club name"], ["icon", "Emoji"], ["category", "Category"], ["description", "Description"]], "Send for approval");
    if (c.status === "rejected") return head(esc(c.name)) + `<div class="empty" style="margin-bottom:16px">Club status: rejected. Update the details below and resubmit for another review.</div>`
      + form("reclub", "Edit and resubmit", [["name", "Club name", "text", c.name], ["icon", "Emoji", "text", c.icon], ["category", "Category", "text", c.category], ["description", "Description", "text", c.description]], "Resubmit for approval");
    if (c.status !== "approved") return head(esc(c.name)) + `<div class="empty">Club status: ${c.status}</div>`;
    const events = S.events.filter(e => e.club_id === c.id), jobs = S.jobs.filter(j => j.club_id === c.id);
    return head(`${esc(c.name)} · ${c.followers_count} followers`)
      + form("event", "Create event", [["title", "Title"], ["kind", "Type", "event|workshop"], ["starts_at", "Date and time", "datetime-local"], ["venue", "Venue"], ["capacity", "Capacity", "number", 100], ["description", "Description"]], "Send for approval")
      + grid(events.map(e => card(esc(e.title), `${when(e.starts_at)} · ${e.status}<br>${S.regs.filter(r => r.event_id === e.id).map(r => esc(r.profiles?.full_name)).join(", ") || "No registrations"}`, btn("Delete", "delEvent", e.id, "danger"))), "No events yet.") + "<br>"
      + form("job", "Open recruitment / volunteering", [["title", "Title"], ["kind", "Type", "team|volunteer"], ["spots", "Spots", "number"], ["closes_on", "Closes on", "date"], ["description", "Description"]], "Publish")
      + grid(jobs.map(j => card(esc(j.title), `${jobInfo(j)}<br>${esc(j.description)}`, btn("Remove", "delJob", j.id, "danger"))), "No openings yet.") + "<br>"
      + grid(S.apps.filter(a => jobs.some(j => j.id === a.recruitment_id)).map(a => {
        const job = jobs.find(j => j.id === a.recruitment_id);
        const accept = a.status === "accepted" ? "" : full(job) ? `<span class="badge orange">spots full</span> ` : btn("Accept", "accept", a.id, "success") + " ";
        return card(esc(a.profiles?.full_name), `${esc(job.title)} · ${a.status}<br>${esc(a.message)}`, accept + btn("Reject", "reject", a.id, "danger"));
      }), "No applications yet.") + "<br>"
      + form("news", "Post announcement", [["title", "Title"], ["body", "Message"]], "Post")
      + grid(S.news.filter(n => n.club_id === c.id).map(n => card(esc(n.title), `${when(n.created_at)}<br>${esc(n.body)}`, btn("Remove", "delNews", n.id, "danger"))), "No announcements yet.");
  },
  Admin: () => head("Approvals") + grid([
    ...S.clubs.filter(c => c.status === "pending").map(c => card(`Club: ${esc(c.name)}`, esc(c.description), btn("Approve", "okClub", c.id, "success") + " " + btn("Reject", "noClub", c.id, "danger"))),
    ...S.events.filter(e => e.status === "pending").map(e => card(`Event: ${esc(e.title)}`, `${esc(e.clubs?.name)} · ${when(e.starts_at)}`, btn("Approve", "okEvent", e.id, "success") + " " + btn("Reject", "noEvent", e.id, "danger")))], "Nothing waiting.")
};

function render() {
  const names = VIEWS[mode];
  if (!names.includes(page)) page = names[0];
  $("app").innerHTML = `<div class="shell"><aside class="side"><div class="brand"><div class="logo">C</div><span>CampusHub</span></div></aside><main class="main"><header class="top" style="height:auto;padding:12px 16px;display:block"><div class="tabs" style="margin:0">${names.map(n => `<button class="tab ${n === page ? "active" : ""}" data-page="${n}">${n}</button>`).join("")}<button class="tab" data-page="logout">Log out (${MODES[mode]})</button></div></header><section class="content">${pages[page]()}</section></main></div>`;
  document.querySelector(".side").remove();
  document.querySelector(".main").style.marginLeft = "0";
}

/* ---------- actions ---------- */
const actions = {
  register: id => run(db.from("registrations").insert({ event_id: id }), "Registered"),
  unregister: id => run(db.from("registrations").delete().match({ event_id: id, user_id: me.id })),
  save: id => run(db.from("saved_events").insert({ event_id: id })),
  unsave: id => run(db.from("saved_events").delete().match({ event_id: id })),
  follow: id => run(db.from("follows").insert({ club_id: id })),
  unfollow: id => run(db.from("follows").delete().match({ club_id: id })),
  apply: id => { const message = prompt("Why do you want to join?"); if (message !== null) run(db.from("applications").insert({ recruitment_id: id, message }), "Applied"); },
  accept: id => run(db.from("applications").update({ status: "accepted" }).eq("id", id)),
  reject: id => run(db.from("applications").update({ status: "rejected" }).eq("id", id)),
  resolve: id => run(db.from("lost_items").update({ resolved: true }).eq("id", id)),
  delEvent: id => confirm("Delete this event?") && run(db.from("events").delete().eq("id", id)),
  delJob: id => confirm("Remove this opening and all its applications?") && run(db.from("recruitments").delete().eq("id", id), "Removed"),
  delNews: id => confirm("Remove this announcement?") && run(db.from("announcements").delete().eq("id", id), "Removed"),
  okClub: id => run(db.rpc("set_status", { kind: "club", item: id, new_status: "approved" })),
  noClub: id => run(db.rpc("set_status", { kind: "club", item: id, new_status: "rejected" })),
  okEvent: id => run(db.rpc("set_status", { kind: "event", item: id, new_status: "approved" })),
  noEvent: id => run(db.rpc("set_status", { kind: "event", item: id, new_status: "rejected" }))
};
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act],[data-page]");
  if (!b) return;
  if (b.dataset.page === "logout") return logout();
  if (b.dataset.page) { page = b.dataset.page; return render(); }
  actions[b.dataset.act](Number(b.dataset.id));
});
document.addEventListener("submit", e => {
  const name = e.target.dataset.form;
  if (!name) return;
  e.preventDefault();
  const v = Object.fromEntries(Object.entries(Object.fromEntries(new FormData(e.target))).map(([k, x]) => [k, x === "" ? null : x]));
  const club_id = S.clubs.find(c => c.owner_id === me.id)?.id;
  if (name === "profile") run(db.from("profiles").update(v).eq("id", me.id), "Saved");
  if (name === "lost") run(db.from("lost_items").insert(v), "Posted");
  if (name === "club") run(db.from("clubs").insert({ ...v, icon: v.icon || "🎯" }), "Sent for approval");
  if (name === "reclub") run(db.rpc("resubmit_club", { item: club_id, new_name: v.name, new_icon: v.icon || "🎯", new_category: v.category, new_description: v.description }), "Resubmitted for approval");
  if (name === "event") run(db.from("events").insert({ ...v, club_id, capacity: v.capacity || 100, starts_at: new Date(v.starts_at).toISOString() }), "Sent for approval");
  if (name === "job") run(db.from("recruitments").insert({ ...v, club_id }), "Published");
  if (name === "news") run(db.from("announcements").insert({ ...v, club_id }), "Posted");
});

async function boot() {
  const { data, error } = await db.auth.getSession();
  const session = data.session;
  const linkError = link.get("error_description"), fromReset = link.get("type") === "recovery";
  if (linkError || fromReset) history.replaceState(null, "", location.pathname + location.search);
  link.delete("error_description"); link.delete("type");
  if (linkError) return authScreen(`${linkError}. If you were resetting your password, choose "Forgot password?" to get a new link.`);
  // Remember the reset across a page reload, so it can't be skipped by accident.
  if (fromReset && session) sessionStorage.setItem("recovering", "1");
  if (session) return sessionStorage.getItem("recovering") ? newPasswordScreen(session.user) : start(session.user);
  sessionStorage.removeItem("recovering");
  if (fromReset) return authScreen('That reset link could not be used. Choose "Forgot password?" to get a new one.');
  if (error?.name === "AuthRetryableFetchError") return errorScreen(error.message, boot);
  authScreen();
}
boot();

const db = window.supabase.createClient(CASTLE.url, CASTLE.key);
const main = document.getElementById("main");
const nav = document.getElementById("nav");
const TYPES = { cat: "Cat", dog: "Dog", small: "Small pet" };
const STATUS = { pending: "Waiting for approval", confirmed: "Confirmed", rejected: "Rejected", cancelled: "Cancelled" };

let me = null;          // the logged-in customer's profile
let afterLogin = "";    // page to return to after logging in
let notice = null;      // message to show on the next page
let turn = 0;           // stops a slow page from replacing a newer one

// ---------- Helpers ----------
// esc() makes customer text safe to put in the page. Always use it.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rm = n => "RM " + Number(n).toFixed(2);
const day = (add = 0) => new Date(Date.now() + add * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
const nice = d => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const nights = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const go = page => location.hash === "#" + page ? show() : location.hash = page;

async function ask(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
function explain(e) {
  if (["PGRST205", "PGRST202", "42P01"].includes(e.code)) return "The database tables are missing. Run schema.sql in Supabase, then reload this page.";
  if (/fetch/i.test(e.message)) return "Can't reach the database. Check your internet, and that your Supabase project isn't paused.";
  return e.message || "Something went wrong. Try again.";
}
function say(text, good) {
  document.getElementById("msg")?.remove();
  const p = document.createElement("p");
  p.id = "msg"; p.textContent = text;
  p.setAttribute("role", good ? "status" : "alert");
  if (good) p.className = "good";
  (main.querySelector(".wrap") || main).prepend(p);
  p.scrollIntoView({ block: "center" });
}
// Runs an action, locks the button meanwhile, and shows any error
async function run(button, action) {
  button.disabled = true;
  try { await action(); } catch (e) { say(explain(e)); }
  button.disabled = false;
}
function onSubmit(action) {
  main.querySelector("form").addEventListener("submit", e => {
    e.preventDefault();
    run(e.target.querySelector(".btn"), () => action(Object.fromEntries(new FormData(e.target))));
  });
}
async function loadMe() {
  const { data } = await db.auth.getSession();
  const user = data.session?.user;
  me = user ? await ask(db.from("profiles").select("*").eq("id", user.id).maybeSingle()) : null;
  if (user && !me) {
    await db.auth.signOut();
    throw new Error("This account was made before the database was set up. Delete it in Supabase under Authentication, then register again.");
  }
}

// ---------- Pages ----------
const pages = {
  help() {
    return { html: `<h1>Help center</h1>
      <h2>How do I book?</h2><p>Log in, add your pet, then choose <a href="#book">Book a stay</a>.</p>
      <h2>How do I cancel?</h2><p>Open <a href="#bookings">My stays</a> and cancel any time before check-in day.</p>
      <h2>How do I pay?</h2><p>Pay at the counter when you arrive.</p>` };
  },
  async home() {
    const rooms = await ask(db.from("rooms").select("*").order("id"));
    return { html: `
      <section class="hero"><div class="wrap">
        <h1>Every pet gets a castle</h1>
        <p>Leave your pet with us while you're away. Pick a door to book.</p>
        ${document.getElementById("castle").innerHTML}
      </div></section>
      <section class="wrap"><h2>Rooms and prices</h2><div class="scroll"><table>
        <tr><th>Room</th><th>For</th><th>Rooms we have</th><th>Per night</th></tr>
        ${rooms.map(r => `<tr><td><strong>${esc(r.name)}</strong></td><td>${TYPES[r.pet_type]}</td><td>${r.capacity}</td><td class="num">${rm(r.price_per_night)}</td></tr>`).join("")}
      </table></div></section>` };
  },

  login() {
    return { html: `<h1>Log in</h1><form>
        <label>Email <input name="email" type="email" autocomplete="email" required></label>
        <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn">Log in</button></form>
        <p>New here? <a href="#register">Register</a></p>`,
      ready: () => onSubmit(async f => {
        await ask(db.auth.signInWithPassword({ email: f.email, password: f.password }));
        await loadMe(); go(afterLogin || (me.is_admin ? "admin" : "bookings")); afterLogin = "";
      }) };
  },

  register() {
    return { html: `<h1>Register</h1><form>
        <label>Your name <input name="full_name" autocomplete="name" maxlength="80" required></label>
        <label>Phone <input name="phone" type="tel" autocomplete="tel" maxlength="20" required></label>
        <label>Email <input name="email" type="email" autocomplete="email" required></label>
        <label>Password (at least 8 characters) <input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
        <button class="btn">Register</button></form>
        <p>Already registered? <a href="#login">Log in</a></p>`,
      ready: () => onSubmit(async f => {
        const { session } = await ask(db.auth.signUp({ email: f.email, password: f.password,
          options: { data: { full_name: f.full_name, phone: f.phone } } }));
        if (!session) return say("Check your email and click the link to finish registering.", true);
        await loadMe();
        notice = "You're registered. Add your first pet to start booking.";
        go("pets");
      }) };
  },

  async pets() {
    const pets = await ask(db.from("pets").select("*").eq("owner_id", me.id).order("id"));
    return { html: `<h1>My pets</h1>
        ${pets.length ? `<div class="scroll"><table><tr><th>Name</th><th>Type</th><th>Care notes</th></tr>
          ${pets.map(p => `<tr><td><strong>${esc(p.name)}</strong></td><td>${TYPES[p.pet_type]}</td><td>${esc(p.notes) || "None"}</td></tr>`).join("")}</table></div>
          <p><a class="btn" href="#book">Book a stay</a></p>` : "<p>No pets yet. Add one below.</p>"}
        <h2>Add a pet</h2><form>
        <label>Name <input name="name" maxlength="60" required></label>
        <label>Type <select name="pet_type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
        <label>Care notes (optional) <textarea name="notes" rows="3" maxlength="500" placeholder="Food, medicine, habits"></textarea></label>
        <button class="btn">Add pet</button></form>`,
      ready: () => onSubmit(async f => {
        await ask(db.from("pets").insert({ name: f.name.trim(), pet_type: f.pet_type, notes: f.notes.trim() }));
        notice = `${f.name.trim()} is added.`; await show();
      }) };
  },

  async book(type) {
    const [pets, rooms] = await Promise.all([
      ask(db.from("pets").select("*").eq("owner_id", me.id).order("id")),
      ask(db.from("rooms").select("*").order("id"))]);
    if (!pets.length) return { html: `<h1>Book a stay</h1><p>Add your pet first, then you can book a room.</p><a class="btn" href="#pets">Add a pet</a>` };
    const first = pets.find(p => p.pet_type === type) || pets[0];
    return { html: `<h1>Book a stay</h1><form>
        <label>Pet <select name="pet">${pets.map(p => `<option value="${p.id}" ${p === first ? "selected" : ""}>${esc(p.name)} (${TYPES[p.pet_type]})</option>`).join("")}</select></label>
        <label>Room <select name="room" required></select></label>
        <div class="two"><label>Check-in <input name="from" type="date" min="${day()}" value="${day(1)}" required></label>
        <label>Check-out <input name="to" type="date" value="${day(2)}" required></label></div>
        <p class="total" aria-live="polite"></p>
        <button class="btn">Book this stay</button></form>`,
      ready() {
        const f = main.querySelector("form").elements;
        const fillRooms = () => {
          const pet = pets.find(p => p.id == f.pet.value);
          f.room.innerHTML = rooms.filter(r => r.pet_type === pet.pet_type).map(r => `<option value="${r.id}">${esc(r.name)}, ${rm(r.price_per_night)} a night</option>`).join("");
        };
        const total = () => {
          if (f.from.value) {
            const next = new Date(Date.parse(f.from.value) + 864e5).toISOString().slice(0, 10);
            f.to.min = next;
            if (f.to.value && f.to.value < next) f.to.value = next;
          }
          const n = nights(f.from.value, f.to.value), room = rooms.find(r => r.id == f.room.value);
          main.querySelector(".total").textContent = n > 0 && room
            ? `${n} night${n > 1 ? "s" : ""}, ${rm(n * room.price_per_night)} in total. Pay at the counter.` : "Choose your dates to see the price.";
        };
        fillRooms(); total();
        f.pet.addEventListener("change", () => { fillRooms(); total(); });
        [f.room, f.from, f.to].forEach(x => x.addEventListener("change", total));
        onSubmit(async v => {
          await ask(db.rpc("create_booking", { p_pet: +v.pet, p_room: +v.room, p_in: v.from, p_out: v.to }));
          notice = "Your stay is booked. We'll confirm it soon."; go("bookings");
        });
      } };
  },

  async bookings() {
    const [list, pets, rooms] = await Promise.all([
      ask(db.from("bookings").select("*").eq("owner_id", me.id).order("check_in", { ascending: false })),
      ask(db.from("pets").select("*")), ask(db.from("rooms").select("*"))]);
    return { html: `<h1>My stays</h1>
        ${list.length ? bookingTable(list, pets, rooms, b => ["pending", "confirmed"].includes(b.status) && b.check_in > day()
          ? `<button class="btn plain" data-id="${b.id}">Cancel booking</button>` : "") : "<p>No bookings yet.</p>"}
        <p><a class="btn" href="#book">Book a stay</a></p>`,
      ready: () => main.querySelectorAll("[data-id]").forEach(btn => btn.onclick = () => {
        if (!btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = "Click again to cancel"; return; }
        run(btn, async () => { await ask(db.rpc("cancel_booking", { p_id: +btn.dataset.id })); notice = "Booking cancelled."; await show(); });
      }) };
  },

  async admin() {
    if (!me.is_admin) return { html: "<h1>Front desk</h1><p>This page is for hotel staff.</p>" };
    const [list, pets, rooms, people] = await Promise.all([
      ask(db.from("bookings").select("*").order("check_in", { ascending: false })),
      ask(db.from("pets").select("*")), ask(db.from("rooms").select("*")), ask(db.from("profiles").select("*"))]);
    list.sort((a, b) => (b.status === "pending") - (a.status === "pending"));
    return { html: `<h1>Front desk</h1><p>${list.filter(b => b.status === "pending").length} waiting for approval</p>
        ${list.length ? bookingTable(list, pets, rooms, b => b.status === "pending"
          ? `<button class="btn plain" data-id="${b.id}" data-to="confirmed">Confirm</button><button class="btn plain" data-id="${b.id}" data-to="rejected">Reject</button>` : "", people) : "<p>No bookings yet.</p>"}`,
      ready: () => main.querySelectorAll("[data-id]").forEach(btn => btn.onclick = () => run(btn, async () => {
        await ask(db.rpc("review_booking", { p_id: +btn.dataset.id, p_status: btn.dataset.to }));
        notice = `Booking ${btn.dataset.to}.`; await show();
      })) };
  }
};

function bookingTable(list, pets, rooms, actions, people) {
  const find = (rows, id) => rows.find(r => r.id === id) || {};
  return `<div class="scroll"><table><tr>${people ? "<th>Customer</th>" : ""}<th>Pet</th><th>Room</th><th>Dates</th><th>Total</th><th>Status</th><th></th></tr>
    ${list.map(b => {
      const pet = find(pets, b.pet_id), who = people && find(people, b.owner_id);
      return `<tr>${who ? `<td>${esc(who.full_name)}<br><small>${esc(who.phone)}</small></td>` : ""}
        <td><strong>${esc(pet.name)}</strong>${who && pet.notes ? `<br><small>${esc(pet.notes)}</small>` : ""}</td><td>${esc(find(rooms, b.room_id).name)}</td>
        <td class="num">${nice(b.check_in)}<br>to ${nice(b.check_out)}</td><td class="num">${rm(b.total)}</td>
        <td class="s-${b.status}">${STATUS[b.status]}</td><td>${actions(b)}</td></tr>`;
    }).join("")}</table></div>`;
}

// ---------- Page switching ----------
function drawNav(page) {
  const link = ([key, text]) => `<a href="#${key}" ${key === page ? 'aria-current="page"' : ""}>${text}</a>`;
  const links = [["book", "Book a stay"], ["bookings", "My stays"]];
  if (me) links.push(["pets", "My pets"]);
  if (me?.is_admin) links.push(["admin", "Front desk"]);
  nav.innerHTML = links.map(link).join("");

  const account = document.getElementById("account");
  account.innerHTML = (me ? "<button>Log out</button>" : link(["login", "Log in"])) + `<a class="help" href="#help">Help center</a>`;
  const out = account.querySelector("button");
  if (out) out.onclick = async () => { await db.auth.signOut({ scope: "local" }); me = null; go("home"); };
}
async function show() {
  const mine = ++turn;
  let [page, extra] = location.hash.slice(1).split("/");
  if (!Object.hasOwn(pages, page)) page = "home";
  if (!me && ["pets", "book", "bookings", "admin"].includes(page)) {
    afterLogin = location.hash.slice(1); notice = "Log in or register first."; return location.replace("#login");
  }
  let view;
  try { view = await pages[page](extra); }
  catch (e) { view = { html: `<div class="wrap"><h1>Your Pet Castle</h1></div>`, error: explain(e) }; }
  if (mine !== turn) return;
  drawNav(page);
  main.className = page === "home" ? "home" : "";
  main.innerHTML = view.html;
  view.ready?.();
  window.scrollTo(0, 0);
  if (view.error) say(view.error);
  else if (notice) { say(notice, true); }
  notice = null;
}
window.addEventListener("hashchange", show);
loadMe().then(show, async e => { await show(); say(explain(e)); });

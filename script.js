const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = v => new Date(v + "T00:00:00");
const fmtTime = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const esc = t => { const d = document.createElement("div"); d.textContent = t; return d.innerHTML; };

const offDates = [];

// ---------- Subject rows ----------
$("subjectCount").addEventListener("input", () => {
  const n = Math.min(parseInt($("subjectCount").value) || 0, 15);
  const box = $("subjectFields");
  while (box.children.length > n) box.lastChild.remove();
  while (box.children.length < n) {
    const i = box.children.length + 1;
    const card = document.createElement("div");
    card.className = "subject-card";
    card.innerHTML = `
      <input type="text" class="s-name" placeholder="Subject ${i} name" required>
      <input type="number" class="s-total" min="1" placeholder="Total chapters" required>
      <input type="number" class="s-done" min="0" value="0" title="Chapters already completed" placeholder="Chapters done">
      <select class="s-diff">
        <option value="0.8">Difficulty: Easy</option>
        <option value="1" selected>Difficulty: Medium</option>
        <option value="1.3">Difficulty: Hard</option>
      </select>
      <select class="s-size">
        <option value="0.7">Chapters: Short</option>
        <option value="1" selected>Chapters: Medium</option>
        <option value="1.5">Chapters: Long</option>
      </select>
      <label>Exam date <input type="date" class="s-exam"></label>
      <input type="text" class="s-weak" placeholder="Weak topics (optional)">`;
    box.appendChild(card);
  }
});

// ---------- Days off ----------
function renderOff() {
  $("offList").innerHTML = offDates
    .map((v, i) => `<li>${parseDate(v).toDateString()} <button type="button" data-i="${i}">×</button></li>`)
    .join("");
}
$("addOff").addEventListener("click", () => {
  const v = $("offDate").value;
  if (!v || offDates.includes(v)) return;
  offDates.push(v);
  offDates.sort();
  renderOff();
});
$("offList").addEventListener("click", e => {
  if (e.target.dataset.i !== undefined) {
    offDates.splice(+e.target.dataset.i, 1);
    renderOff();
  }
});

// ---------- Build the timetable ----------
$("planner-form").addEventListener("submit", e => {
  e.preventDefault();

  const days = parseInt($("daysLeft").value);
  const hours = parseFloat($("hoursPerDay").value);
  const weekendHours = $("weekendHours").value === "" ? hours : parseFloat($("weekendHours").value);
  const sessionLen = parseInt($("sessionLen").value) || 45;
  const breakLen = parseInt($("breakLen").value) || 0;
  const startMin = parseInt($("prefTime").value);
  const practice = $("practice").checked;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Read subjects and turn each chapter into a "unit" of work
  const subjects = [...document.querySelectorAll(".subject-card")].map(c => {
    const q = s => c.querySelector(s);
    const total = parseInt(q(".s-total").value);
    const done = Math.min(parseInt(q(".s-done").value) || 0, total);
    const diff = parseFloat(q(".s-diff").value);
    const cost = diff * parseFloat(q(".s-size").value);
    const exam = q(".s-exam").value;
    let examIdx = exam ? Math.round((parseDate(exam) - today) / 864e5) : days;
    examIdx = Math.max(1, Math.min(examIdx, days));

    const units = [];
    for (let k = done + 1; k <= total; k++) units.push({ label: `Chapter ${k}`, left: cost });
    const weak = q(".s-weak").value.trim();
    if (weak) units.splice(Math.ceil(units.length / 2), 0, { label: `Weak topics: ${weak}`, left: 1 });

    return { name: q(".s-name").value.trim(), units, examIdx, diff };
  });

  // Revision days depend on the goal and the days left (or the user's own number)
  const auto = days >= 14 ? 3 : days >= 7 ? 2 : days >= 3 ? 1 : 0;
  const adj = { pass: -1, good: 0, top: 1 }[$("goal").value];
  const revInput = $("revDays").value;
  let rev = revInput === "" ? auto + adj : parseInt(revInput);
  rev = Math.max(0, Math.min(rev, days - 1));
  const studyEnd = days - rev;

  // Choose the subject that is most urgent (most work left per day remaining)
  function pick(d, last) {
    let pool = subjects.filter(s => s.units.length && s.examIdx > d);
    if (!pool.length) pool = subjects.filter(s => s.units.length);
    let best = null, top = -1;
    pool.forEach(s => {
      const need = s.units.reduce((a, u) => a + u.left, 0);
      const until = Math.max(1, Math.min(s.examIdx, studyEnd) - d);
      let score = (need / until) * s.diff;
      if (s === last) score *= 0.6; // avoid the same subject back to back
      if (score > top) { top = score; best = s; }
    });
    return best;
  }

  // Go through each day and fill its sessions
  const plan = [];
  let last = null, revCount = 0;
  for (let d = 0; d < days; d++) {
    const date = new Date(today);
    date.setDate(today.getDate() + d);
    const weekend = [0, 6].includes(date.getDay());
    const isOff = offDates.includes(dateStr(date));
    const h = weekend ? weekendHours : hours;
    const n = isOff ? 0 : Math.floor((h * 60 + breakLen) / (sessionLen + breakLen));
    const isRev = d >= studyEnd;
    const sessions = [];

    for (let s = 0; s < n; s++) {
      let text = null;
      if (isRev) {
        const live = subjects.filter(x => x.examIdx > d);
        const pool = live.length ? live : subjects;
        const sub = pool[Math.floor(revCount / (practice ? 2 : 1)) % pool.length];
        text = (practice && revCount % 2 === 1 ? "Practice test: " : "Revise: ") + sub.name;
        revCount++;
      } else {
        const sub = pick(d, last);
        if (!sub) break; // everything is finished
        const u = sub.units[0];
        text = `${sub.name} – ${u.label}${u.started ? " (continued)" : ""}`;
        u.started = true;
        u.left -= 1;
        if (u.left <= 0.25) sub.units.shift();
        last = sub;
      }
      const start = startMin + s * (sessionLen + breakLen);
      sessions.push(`${fmtTime(start)}–${fmtTime(start + sessionLen)}  ${esc(text)}`);
    }
    plan.push({ d, date, isOff, isRev, weekend, sessions });
  }

  // Check whether everything fitted
  const unfinished = subjects.reduce((a, s) => a + s.units.reduce((x, u) => x + Math.max(0, u.left), 0), 0);

  // Show the result
  const name = $("studentName").value.trim();
  const exam = $("examName").value.trim();
  let html = `<h2>Study timetable${name ? " for " + esc(name) : ""}${exam ? " – " + esc(exam) : ""}</h2>`;
  if (unfinished > 0.25) {
    html += `<p class="warning">Not enough time: about ${Math.ceil(unfinished)} more session(s) are needed.
      Try more study hours, fewer days off, or fewer revision days.</p>`;
  }
  html += `<button type="button" onclick="window.print()">Print</button>
    <table><tr><th>Day</th><th>Date</th><th>Plan</th><th>Hours</th></tr>`;

  plan.forEach(p => {
    const tag = p.isOff ? "Day off" : p.isRev ? "Revision day" : p.weekend ? "Weekend" : "";
    const body = p.isOff ? "Rest day"
      : p.sessions.length ? p.sessions.join("<br>") : "Free / no sessions";
    html += `<tr class="${p.isOff ? "off" : p.isRev ? "revision" : ""}">
      <td>${p.d + 1}<br><span class="tag">${tag}</span></td>
      <td>${p.date.toDateString()}</td>
      <td>${body}</td>
      <td>${(p.sessions.length * sessionLen / 60).toFixed(1)} h</td>
    </tr>`;
  });
  $("result").innerHTML = html + "</table>";
});
"use strict";

const $ = id => document.getElementById(id);

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};

const shiftDate = (date, amount) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate()+amount);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};

const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[c]));

const emptyData = () => ({
  version: 3,
  username: "Mon espace",
  accent: "violet",
  points: 0,
  totalXP: 0,
  skin: "default",
  ownedSkins: ["default"],
  shields: 0,
  perfectDays: [],
  taskRewards: [],
  weeklyRewards: [],
  protectedDays: [],
  routines: [],
  checks: {},
  sleep: [],
  activities: [],
  events: [],
  goals: [],
  notes: [],
  history: [],
  widgetOrder: ["overview","habits","sleep","sport","screen","goals","weekly","badges","notes"],
  widgetSizes: {}
});

let data;
try {
  data = JSON.parse(localStorage.getItem("myday-v3")) || emptyData();
} catch {
  data = emptyData();
}

function normalizeData() {
  const defaults = emptyData();
  data = {...defaults, ...data};
  Object.keys(defaults).forEach(k => {
    if (data[k] === undefined) data[k] = defaults[k];
  });
  ["ownedSkins","perfectDays","taskRewards","weeklyRewards","protectedDays"].forEach(k => {
    if (!Array.isArray(data[k])) data[k] = defaults[k];
  });
  data.points = Number(data.points || 0);
  data.totalXP = Number(data.totalXP || 0);
  data.shields = Number(data.shields || 0);
  if (!data.ownedSkins.includes("default")) data.ownedSkins.unshift("default");
}
normalizeData();

let currentPage = "dashboard";
let calendarDate = new Date();
let chartRefs = {};
let editingNoteId = null;
let organizing = false;

const save = () => localStorage.setItem("myday-v3", JSON.stringify(data));

const addHistory = (text, type = "info") => {
  data.history.unshift({id:uid(), date:todayISO(), text, type});
  data.history = data.history.slice(0,100);
};

const routinesForDate = date => data.routines.filter(r => {
  if (r.repeat === "daily") return true;
  if (r.repeat === "weekdays") {
    const day = new Date(`${date}T12:00:00`).getDay();
    return day >= 1 && day <= 5;
  }
  if (r.repeat === "weekly") {
    return new Date(`${date}T12:00:00`).getDay() ===
      new Date(`${r.date || date}T12:00:00`).getDay();
  }
  return (r.date || todayISO()) === date;
});

const isDone = (id, date = todayISO()) =>
  (data.checks[date] || []).includes(id);

function toast(message) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = message;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

function openDialog(id) {
  const d = $(id);
  if (d.showModal) d.showModal();
  else d.setAttribute("open", "");
}

function closeDialog(id) {
  const d = $(id);
  if (d.close) d.close();
  else d.removeAttribute("open");
}

function go(page) {
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  const target = $(`page-${page}`);
  if (target) target.classList.add("active");

  document.querySelectorAll(".nav-link[data-page]").forEach(b => {
    b.classList.toggle("active", b.dataset.page === page);
  });

  currentPage = page;

  const titles = {
    dashboard:"Mon Dashboard",
    routines:"Mes routines",
    calendar:"Calendrier",
    stats:"Statistiques & bilans",
    goals:"Mes objectifs",
    notes:"Notes personnelles",
    profile:"Mon profil",
    shop:"Boutique MYDAY",
    detail:"Détails"
  };

  $("pageTitle").textContent = titles[page] || "MYDAY";
  $("sidebar").classList.remove("open");

  if (page === "dashboard") renderDashboard();
  if (page === "routines") renderRoutines();
  if (page === "calendar") renderCalendar();
  if (page === "stats") renderStats();
  if (page === "goals") renderGoals();
  if (page === "notes") renderNotes();
  if (page === "profile") renderProfile();
  if (page === "shop") renderShop();
}

function streak() {
  let n = 0;
  let d = todayISO();

  while (true) {
    const has = routinesForDate(d).some(r => isDone(r.id,d)) || (data.protectedDays || []).includes(d);
    if (!has) break;
    n++;
    d = shiftDate(d,-1);
    if (n > 365) break;
  }
  return n;
}

function percentFor(date) {
  const rs = routinesForDate(date);
  return rs.length
    ? Math.round(rs.filter(r => isDone(r.id,date)).length / rs.length * 100)
    : 0;
}

function weekDates() {
  return Array.from({length:7},(_,i) => shiftDate(todayISO(),i-6));
}

function weekPercent() {
  const ds = weekDates();
  const vals = ds.map(percentFor).filter((v,i) => routinesForDate(ds[i]).length);
  return vals.length ? Math.round(vals.reduce((a,b) => a+b,0)/vals.length) : 0;
}

function drawChart(id, config) {
  const canvas = $(id);
  if (!canvas || !window.Chart) return;

  if (chartRefs[id]) chartRefs[id].destroy();

  chartRefs[id] = new Chart(canvas, {
    ...config,
    options: {
      responsive:true,
      maintainAspectRatio:false,
      plugins:{
        legend:{
          labels:{
            color:"#bfb3d0",
            boxWidth:10,
            font:{family:"DM Sans"}
          }
        }
      },
      scales: config.type === "doughnut" ? {} : {
        x:{ticks:{color:"#9f93b2"},grid:{display:false}},
        y:{ticks:{color:"#9f93b2"},grid:{color:"rgba(190,165,220,.08)"},beginAtZero:true}
      },
      ...config.options
    }
  });
}

function baseChart(type, labels, values, label, color = "#a77aff") {
  return {
    type,
    data:{
      labels,
      datasets:[{
        label,
        data:values,
        backgroundColor:type === "line" ? color+"33" : color,
        borderColor:color,
        borderWidth:2,
        tension:.35,
        fill:type === "line",
        borderRadius:7,
        pointRadius:3
      }]
    },
    options:{plugins:{legend:{display:false}}}
  };
}

function importanceText(v) {
  return v === "high" ? "Prioritaire" : v === "low" ? "Faible" : "Normale";
}

function fmtHours(v) {
  return Number(v).toLocaleString("fr-FR",{maximumFractionDigits:2});
}

function fmtMinutes(v) {
  const n = Number(v) || 0;
  return n >= 60
    ? `${Math.floor(n/60)} h ${n%60 ? n%60+" min" : ""}`
    : `${n} min`;
}

function formatDate(d) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR",{
    day:"numeric",month:"short"
  });
}

function repeatText(v) {
  return ({
    none:"Une seule fois",
    daily:"Tous les jours",
    weekdays:"Lun. à ven.",
    weekly:"Chaque semaine"
  })[v] || "Une seule fois";
}

/* DASHBOARD */

function renderDashboard() {
  $("welcomeName").textContent =
    data.username === "Mon espace" ? "!" : `, ${data.username} !`;

  $("sidebarName").textContent = data.username;

const selectedSkin = skinCatalog.find(s => s.id === data.skin) || skinCatalog[0];

$("sidebarAvatar").textContent = selectedSkin.face;
$("sidebarAvatar").classList.add("skin-avatar");

const brandSkin = $("brandSkin");

brandSkin.textContent = selectedSkin.face;

brandSkin.classList.remove(
  "rarity-commun",
  "rarity-rare",
  "rarity-épique",
  "rarity-légendaire"
);

brandSkin.classList.add(
  `rarity-${selectedSkin.rarity.toLowerCase()}`
);

  $("fullDate").textContent = new Date().toLocaleDateString("fr-FR",{
    weekday:"long",day:"numeric",month:"long"
  });

  $("todayLabel").textContent = new Date().toLocaleDateString("fr-FR",{
    weekday:"long",day:"numeric",month:"long"
  }).toUpperCase();

  const rs = routinesForDate(todayISO());
  const done = rs.filter(r => isDone(r.id)).length;
  const p = rs.length ? Math.round(done/rs.length*100) : 0;

  $("dailyPercent").textContent = p+"%";
  $("dailyRing").style.background =
    `conic-gradient(var(--purple) ${p*3.6}deg,#393047 0deg)`;

  $("tasksDone").textContent = done;
  $("tasksTotal").textContent = rs.length;
  $("weekPercent").textContent = weekPercent()+"%";
  $("streakCount").textContent = streak();
  $("streakCaption").textContent =
    streak() ? "Continue sur ta lancée !" : "Ta série commence ici !";

  $("dashboardRoutines").innerHTML = rs.slice(0,4).map(r => `
    <div class="mini-item">
      <input type="checkbox" data-check="${esc(r.id)}" ${isDone(r.id)?"checked":""}>
      <div class="grow">
        <b>${esc(r.name)}</b>
        <small>${esc(r.time || r.category)}</small>
      </div>
      <span class="importance ${r.importance}">${importanceText(r.importance)}</span>
    </div>
  `).join("") || '<p class="empty">Ajoute ta première routine pour commencer.</p>';

  const lastSleep = [...data.sleep].sort((a,b) => b.date.localeCompare(a.date))[0];
  $("sleepMetric").textContent = lastSleep ? `${fmtHours(lastSleep.hours)} h` : "—";
  $("sleepCaption").textContent = lastSleep
    ? `Dernière nuit · ${formatDate(lastSleep.date)}`
    : "Ajoute ta dernière nuit";

  const weekActivities = data.activities.filter(a =>
    a.type === "sport" && weekDates().includes(a.date)
  );

  $("sportMetric").textContent =
    weekActivities.reduce((s,a) => s+Number(a.minutes),0)+" min";

  const lastScreen = [...data.activities]
    .filter(a => a.type === "screen")
    .sort((a,b) => b.date.localeCompare(a.date))[0];

  $("screenMetric").textContent =
    lastScreen ? fmtMinutes(lastScreen.minutes) : "—";

  $("dashboardGoals").innerHTML = data.goals.slice(0,3).map(g => `
    <div class="mini-item">
      <div class="grow">
        <b>${esc(g.name)}</b>
        <small>${Math.min(100,Math.round(g.value/g.target*100))}% · ${g.value}/${g.target} ${esc(g.unit)}</small>
      </div>
    </div>
  `).join("") || '<p class="empty">Aucun objectif pour le moment.</p>';

  $("dashboardBadges").innerHTML = badgeData()
    .filter(b => b.unlocked)
    .slice(0,4)
    .map(b => `<div class="badge-item"><span>${b.icon}</span><small>${b.name}</small></div>`)
    .join("") || '<p class="empty">Tes premiers badges arrivent bientôt.</p>';

  const note = data.notes[0];
  $("dashboardNote").textContent = note
    ? `${note.title}: ${note.text}`
    : "Aucune note pour le moment.";

  renderWidgetOrder();
  drawMiniCharts();
  drawWeeklyChart();
}

function drawMiniCharts() {
  const days = weekDates();

  const sleepVals = days.map(d => {
    const x = data.sleep.find(s => s.date === d);
    return x ? Number(x.hours) : 0;
  });

  const sportVals = days.map(d =>
    data.activities.filter(a => a.date === d && a.type === "sport")
      .reduce((s,a) => s+Number(a.minutes),0)
  );

  const screenVals = days.map(d =>
    data.activities.filter(a => a.date === d && a.type === "screen")
      .reduce((s,a) => s+Number(a.minutes),0)
  );

  const ids = ["sleepMiniChart","sportMiniChart","screenMiniChart"];
  const values = [sleepVals,sportVals,screenVals];
  const labels = ["Sommeil","Sport","Écran"];
  const colors = ["#a77aff","#ff9b62","#f16bb2"];

  ids.forEach((id,i) => {
    drawChart(id,baseChart("line",["L","M","M","J","V","S","D"],values[i],labels[i],colors[i]));
  });
}

function drawWeeklyChart() {
  const ds = weekDates();
  drawChart("weeklyChart",baseChart(
    "bar",
    ds.map(d => new Date(d+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short"})),
    ds.map(percentFor),
    "Progression",
    "#a77aff"
  ));
}

function renderWidgetOrder() {
  const grid = $("widgetGrid");
  const widgets = [...grid.querySelectorAll(".widget")];

  data.widgetOrder.forEach(id => {
    const w = widgets.find(x => x.dataset.widget === id);
    if (w) grid.append(w);
  });

  widgets.forEach(w => {
    w.classList.toggle("size-large",data.widgetSizes[w.dataset.widget] === "large");
    w.classList.toggle("size-small",data.widgetSizes[w.dataset.widget] === "small");
    w.draggable = organizing;
    w.classList.toggle("organize",organizing);
  });
}

/* ROUTINES */

function renderRoutines() {
  const filter = $("routineFilter")?.value || "all";
  let rs = routinesForDate(todayISO());

  if (filter === "active") rs = rs.filter(r => !isDone(r.id));
  if (filter === "done") rs = rs.filter(r => isDone(r.id));

  $("routineSummary").innerHTML = `
    <div class="summary-tile"><strong>${rs.length}</strong><small>Tâches affichées</small></div>
    <div class="summary-tile"><strong>${rs.filter(r => isDone(r.id)).length}</strong><small>Terminées aujourd'hui</small></div>
    <div class="summary-tile"><strong>${percentFor(todayISO())}%</strong><small>Progression du jour</small></div>
  `;

  $("routineList").innerHTML = rs.map(r => `
    <div class="list-item ${isDone(r.id)?"completed":""}">
      <input type="checkbox" data-check="${esc(r.id)}" ${isDone(r.id)?"checked":""}>
      <div class="list-item-main">
        <strong class="routine-name">${esc(r.name)}</strong>
        <small>${esc(r.category)} · ${repeatText(r.repeat)}${r.time?" · "+esc(r.time):""}</small>
      </div>
      <span class="importance ${r.importance}">${importanceText(r.importance)}</span>
      <div class="list-actions">
        <button data-edit-routine="${esc(r.id)}">Modifier</button>
        <button data-delete-routine="${esc(r.id)}">Supprimer</button>
      </div>
    </div>
  `).join("") || '<p class="empty">Aucune tâche dans cette vue. Ajoute une tâche pour commencer !</p>';
}

function toggleRoutine(id,date=todayISO()) {
  data.checks[date] ||= [];
  const arr = data.checks[date];
  const idx = arr.indexOf(id);
  if (idx >= 0) {
    arr.splice(idx,1);
  } else {
    arr.push(id);
    const r = data.routines.find(x => x.id === id);
    if (r) {
      addHistory(`Routine terminée : ${r.name}`,"routine");
      const rewardKey = `${date}:${id}`;
      if (!data.taskRewards.includes(rewardKey)) {
        data.taskRewards.push(rewardKey);
        awardPoints(5, "Tâche terminée");
      }
    }
  }
  const todayTasks = routinesForDate(date);
  if (todayTasks.length && todayTasks.every(r => isDone(r.id,date)) && !data.perfectDays.includes(date)) {
    data.perfectDays.push(date);
    awardPoints(15, "Journée à 100 %");
    toast("Journée parfaite : +15 points !");
  }
  // Un gel de série peut protéger une journée manquée lorsque la série reprend.
  const previous = shiftDate(date,-1);
  if (date === todayISO() && routinesForDate(previous).length > 0 &&
      !routinesForDate(previous).some(r => isDone(r.id,previous)) &&
      data.shields > 0 && !data.protectedDays.includes(previous)) {
    data.shields--;
    data.protectedDays.push(previous);
    toast("Ton gel de série a protégé ta série !");
  }
  save();
  renderAll();
}

function openRoutine(id) {
  const r = data.routines.find(x => x.id === id);
  if (!r) return;

  $("routineId").value = r.id;
  $("routineName").value = r.name;
  $("routineCategory").value = r.category;
  $("routineImportance").value = r.importance;
  $("routineRepeat").value = r.repeat;
  $("routineTime").value = r.time || "";
  $("routineDate").value = r.date || todayISO();
  $("routineDialogTitle").textContent = "Modifier une tâche";
  openDialog("routineDialog");
}

function newRoutine() {
  $("routineForm").reset();
  $("routineId").value = "";
  $("routineDate").value = todayISO();
  $("routineDialogTitle").textContent = "Ajouter une tâche";
  openDialog("routineDialog");
}

/* CALENDRIER */

function renderCalendar() {
  const y = calendarDate.getFullYear();
  const m = calendarDate.getMonth();

  $("calendarMonth").textContent =
    calendarDate.toLocaleDateString("fr-FR",{month:"long",year:"numeric"});

  const first = new Date(y,m,1);
  const offset = (first.getDay()+6)%7;
  const days = new Date(y,m+1,0).getDate();
  const prevDays = new Date(y,m,0).getDate();

  let cells = "";

  ["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].forEach(d => {
    cells += `<div class="calendar-day-name">${d}</div>`;
  });

  for (let i=0;i<42;i++) {
    let day,date,muted=false;

    if (i<offset) {
      day = prevDays-offset+i+1;
      const prev = new Date(y,m,0);
      date = `${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      muted = true;
    } else if (i>=offset+days) {
      day = i-offset-days+1;
      const nd = new Date(y,m+1,day);
      date = `${nd.getFullYear()}-${String(nd.getMonth()+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      muted = true;
    } else {
      day = i-offset+1;
      date = `${y}-${String(m+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
    }

    const events = data.events.filter(e => e.date === date);
    const completed = routinesForDate(date).filter(r => isDone(r.id,date));
    const categoryColors = {"Personnel":"#a77aff","Sport":"#ff9b62","École":"#70a6ff","Bien-être":"#60d9ae","Autre":"#f16bb2"};
    const dots = [...new Set(completed.map(r => r.category))].map(cat =>
      `<i class="calendar-dot-mark" title="${esc(cat)}" style="background:${categoryColors[cat] || "#a77aff"};color:${categoryColors[cat] || "#a77aff"}"></i>`
    ).join("");
    const eventRows = events.slice(0,2).map(e => `<span class="calendar-dot" style="background:${(categoryColors[e.category] || "#a77aff")}25;color:${categoryColors[e.category] || "#d3baff"}">${esc(e.title)}</span>`).join("");

    cells += `
      <div class="calendar-day ${muted?"muted-day":""} ${date===todayISO()?"today":""} ${completed.length?"has-completion":""}">
        <strong>${day}</strong>
        ${dots ? `<div class="calendar-dots">${dots}</div>` : ""}
        ${eventRows}
        ${completed.length ? `<small class="calendar-activity-label">${completed.length} tâche(s) faite(s)</small>` : ""}
      </div>
    `;
  }

  $("calendarGrid").innerHTML = cells;
  let legend = $("calendarLegend");
  if (!legend) {
    legend = document.createElement("div");
    legend.id = "calendarLegend";
    legend.className = "calendar-legend";
    $("calendarGrid").after(legend);
  }
  legend.innerHTML = Object.entries({"Personnel":"#a77aff","Sport":"#ff9b62","École":"#70a6ff","Bien-être":"#60d9ae","Autre":"#f16bb2"})
    .map(([name,color]) => `<span><i class="calendar-dot-mark" style="background:${color};color:${color}"></i>${name}</span>`).join("");

  $("upcomingEvents").innerHTML = data.events
    .filter(e => e.date >= todayISO())
    .sort((a,b) => a.date.localeCompare(b.date))
    .slice(0,8)
    .map(e => `
      <div class="mini-item">
        <span class="metric-icon purple">▦</span>
        <div class="grow"><b>${esc(e.title)}</b><small>${formatDate(e.date)} ${e.time||""} · ${esc(e.category)}</small></div>
        <button class="tiny-btn" data-delete-event="${esc(e.id)}">×</button>
      </div>
    `).join("") || '<p class="empty">Aucun événement à venir.</p>';
}

/* BADGES ET STATISTIQUES */

function badgeData() {
  const done = Object.values(data.checks).reduce((s,a) => s+a.length,0);
  const s = streak();
  const notes = data.notes.length;

  return [
    {name:"Premier pas",icon:"🌱",unlocked:data.routines.length>0},
    {name:"Première victoire",icon:"✨",unlocked:done>=1},
    {name:"En mouvement",icon:"🔥",unlocked:s>=3},
    {name:"Une semaine",icon:"🏅",unlocked:s>=7},
    {name:"Organisé",icon:"📚",unlocked:data.routines.length>=5},
    {name:"Carnet rempli",icon:"📝",unlocked:notes>=5},
    {name:"Objectif en vue",icon:"🎯",unlocked:data.goals.some(g=>g.value>=g.target)}
  ];
}

function renderStats() {
  const done = Object.values(data.checks).reduce((s,a) => s+a.length,0);

  $("statsCards").innerHTML = `
    <div class="stat-card"><strong>${done}</strong><small>Routines cochées au total</small></div>
    <div class="stat-card"><strong>${streak()} 🔥</strong><small>Jours de série actuelle</small></div>
    <div class="stat-card"><strong>${weekPercent()}%</strong><small>Réussite moyenne cette semaine</small></div>
  `;

  const ds = weekDates();

  drawChart("statsRoutineChart",baseChart(
    "bar",
    ds.map(d => new Date(d+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short"})),
    ds.map(d => (data.checks[d] || []).length),
    "Tâches",
    "#a77aff"
  ));

  const sport = data.activities.filter(a => a.type === "sport").reduce((s,a) => s+Number(a.minutes),0);
  const screen = data.activities.filter(a => a.type === "screen").reduce((s,a) => s+Number(a.minutes),0);

  drawChart("statsActivityChart",{
    type:"doughnut",
    data:{
      labels:["Sport (min)","Écran (min)"],
      datasets:[{
        data:[sport,screen],
        backgroundColor:["#ff9b62","#f16bb2"],
        borderWidth:0
      }]
    },
    options:{plugins:{legend:{position:"bottom"}}}
  });

  $("historyList").innerHTML = data.history.slice(0,12).map(h => `
    <div class="history-item">
      <span>${esc(h.text)}</span>
      <small class="muted">${formatDate(h.date)}</small>
    </div>
  `).join("") || '<p class="empty">Ton historique apparaîtra ici.</p>';

  $("allBadges").innerHTML = badgeData().map(b => `
    <div class="badge-item" style="opacity:${b.unlocked?1:.35}">
      <span>${b.icon}</span>
      <b>${b.name}</b>
      <small>${b.unlocked?"Débloqué":"À débloquer"}</small>
    </div>
  `).join("");
}

/* OBJECTIFS ET NOTES */

function renderGoals() {
  $("goalList").innerHTML = data.goals.map(g => {
    const p = Math.min(100,Math.round(g.value/g.target*100));

    return `
      <article class="goal-card">
        <h3>${esc(g.name)}</h3>
        <span class="muted">${g.value} / ${g.target} ${esc(g.unit)}</span>
        <div class="goal-progress"><span style="width:${p}%"></span></div>
        <div class="goal-controls">
          <span class="muted">${p}% accompli</span>
          <button class="tiny-btn" data-goal-change="${esc(g.id)}" data-delta="-1">−</button>
          <button class="tiny-btn" data-goal-change="${esc(g.id)}" data-delta="1">＋</button>
          <button class="tiny-btn" data-goal-delete="${esc(g.id)}">×</button>
        </div>
      </article>
    `;
  }).join("") || '<p class="empty">Aucun objectif pour le moment.</p>';
}

function renderNotes() {
  $("notesList").innerHTML = data.notes.map(n => `
    <article class="note-card">
      <h3>${esc(n.title || "Sans titre")}</h3>
      <small>${formatDate(n.date)}</small>
      <p>${esc(n.text)}</p>
      <div class="row-actions">
        <button class="tiny-btn" data-edit-note="${esc(n.id)}">Modifier</button>
        <button class="tiny-btn" data-delete-note="${esc(n.id)}">Supprimer</button>
      </div>
    </article>
  `).join("") || '<p class="empty">Aucune note enregistrée.</p>';
}

function renderProfile() {
  $("profileName").value = data.username;
  $("accentColor").value = data.accent;
  document.body.classList.toggle("accent-pink",data.accent==="pink");
  document.body.classList.toggle("accent-blue",data.accent==="blue");
  renderSkinChoices();
}

function renderAll() {
  renderDashboard();

  if (currentPage === "routines") renderRoutines();
  if (currentPage === "calendar") renderCalendar();
  if (currentPage === "stats") renderStats();
  if (currentPage === "goals") renderGoals();
  if (currentPage === "notes") renderNotes();
  if (currentPage === "profile") renderProfile();
  if (currentPage === "shop") renderShop();
}

/* PAGES DE DÉTAIL */

function showDetail(type) {
  go("detail");

  const names = {
    sleep:"Sommeil",
    sport:"Sport",
    screen:"Temps d'écran",
    stats:"Statistiques",
    routines:"Mes routines",
    goals:"Mes objectifs"
  };

  $("pageTitle").textContent = names[type] || "Détails";
  $("detailContent").innerHTML = detailMarkup(type);
  drawDetailCharts(type);
}

function detailMarkup(type) {
  if (type === "sleep") {
    const sorted = [...data.sleep].sort((a,b) => a.date.localeCompare(b.date));
    const avg = sorted.length
      ? sorted.reduce((s,x) => s+Number(x.hours),0)/sorted.length
      : 0;

    return `
      <div class="detail-hero">
        <span class="eyebrow">RÉCUPÉRATION</span>
        <h2>Ton sommeil</h2>
        <div class="big-number">${sorted.length?fmtHours(avg)+" h":"—"}</div>
        <p>Moyenne des nuits enregistrées · ${sorted.length} nuit(s)</p>
        <button class="btn btn-light" data-quick="sleep">＋ Ajouter une nuit</button>
      </div>
      <div class="detail-grid">
        <div class="panel"><h3>Évolution du sommeil</h3><div class="detail-chart"><canvas id="detailChart"></canvas></div></div>
        <div class="panel">
          <h3>Historique des nuits</h3>
          ${sorted.slice().reverse().map(x => `
            <div class="history-item">
              <span>${formatDate(x.date)} · ${fmtHours(x.hours)} h</span>
              <small class="muted">${["","Difficile","Correcte","Bonne"][x.quality||2]}</small>
            </div>
          `).join("") || '<p class="empty">Aucune nuit enregistrée.</p>'}
        </div>
      </div>
    `;
  }

  if (type === "sport" || type === "screen") {
    const list = data.activities.filter(a => a.type === type).sort((a,b) => a.date.localeCompare(b.date));
    const total = list.reduce((s,a) => s+Number(a.minutes),0);

    return `
      <div class="detail-hero">
        <span class="eyebrow">${type==="sport"?"ACTIVITÉ":"ÉQUILIBRE NUMÉRIQUE"}</span>
        <h2>${type==="sport"?"Ton activité sportive":"Ton temps d'écran"}</h2>
        <div class="big-number">${fmtMinutes(total)}</div>
        <p>Durée totale enregistrée · ${list.length} entrée(s)</p>
        <button class="btn btn-light" data-quick="${type}">＋ Ajouter une entrée</button>
      </div>
      <div class="detail-grid">
        <div class="panel"><h3>Évolution récente</h3><div class="detail-chart"><canvas id="detailChart"></canvas></div></div>
        <div class="panel">
          <h3>Historique</h3>
          ${list.slice().reverse().map(a => `
            <div class="history-item">
              <span>${formatDate(a.date)} · ${fmtMinutes(a.minutes)}</span>
              <small class="muted">${esc(a.label||"")}</small>
            </div>
          `).join("") || '<p class="empty">Aucune donnée enregistrée.</p>'}
        </div>
      </div>
    `;
  }

  if (type === "routines") {
    return `
      <div class="detail-hero">
        <span class="eyebrow">HABITUDES</span>
        <h2>Tes routines</h2>
        <div class="big-number">${percentFor(todayISO())}%</div>
        <p>Progression aujourd'hui</p>
        <button class="btn btn-light" data-go-page="routines">Gérer mes routines</button>
      </div>
      <div class="panel">
        <h3>Routines prévues aujourd'hui</h3>
        ${routinesForDate(todayISO()).map(r => `
          <div class="history-item">
            <span>${isDone(r.id)?"✓":"○"} ${esc(r.name)}</span>
            <small class="muted">${importanceText(r.importance)}</small>
          </div>
        `).join("") || '<p class="empty">Aucune routine.</p>'}
      </div>
    `;
  }

  if (type === "goals") {
    return `
      <div class="detail-hero">
        <span class="eyebrow">PROJETS</span>
        <h2>Tes objectifs</h2>
        <p>Suis tes avancées et ajuste tes étapes.</p>
        <button class="btn btn-light" data-go-page="goals">Gérer mes objectifs</button>
      </div>
      <div class="goal-grid">
        ${data.goals.map(g => `
          <div class="goal-card">
            <h3>${esc(g.name)}</h3>
            <p>${g.value}/${g.target} ${esc(g.unit)}</p>
            <div class="goal-progress"><span style="width:${Math.min(100,g.value/g.target*100)}%"></span></div>
          </div>
        `).join("")}
      </div>
    `;
  }

  return `
    <div class="detail-hero">
      <span class="eyebrow">BILAN</span>
      <h2>Ton évolution</h2>
      <p>Retrouve les chiffres et les tendances de tes habitudes.</p>
      <button class="btn btn-light" data-go-page="stats">Ouvrir les statistiques complètes</button>
    </div>
  `;
}

function drawDetailCharts(type) {
  if (type !== "sleep" && type !== "sport" && type !== "screen") return;

  const days = weekDates();

  const vals = days.map(d => {
    if (type === "sleep") {
      return data.sleep.find(x => x.date === d)?.hours || 0;
    }
    return data.activities
      .filter(a => a.date === d && a.type === type)
      .reduce((s,a) => s+Number(a.minutes),0);
  });

  drawChart("detailChart",baseChart(
    "line",
    days.map(d => new Date(d+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short"})),
    vals,
    type === "sleep" ? "Heures" : "Minutes",
    type === "sleep" ? "#a77aff" : type === "sport" ? "#ff9b62" : "#f16bb2"
  ));
}

/* SAISIE RAPIDE */

function quick(type) {
  if (type === "routine") {
    newRoutine();
    return;
  }

  if (type === "sleep") {
    $("sleepDate").value = todayISO();
    openDialog("sleepDialog");
    return;
  }

  if (type === "sport" || type === "screen") {
    $("activityForm").reset();
    $("activityType").value = type;
    $("activityDialogTitle").textContent =
      type === "sport" ? "Enregistrer une séance de sport" : "Enregistrer le temps d'écran";
    $("activityDate").value = todayISO();
    openDialog("activityDialog");
    return;
  }

  if (type === "note") {
    go("notes");
    $("noteTitle").focus();
    return;
  }

  if (type === "event") {
    $("eventDate").value = todayISO();
    openDialog("eventDialog");
  }
}

/* DÉPLACEMENT DES WIDGETS */

function setupDrag() {
  const grid = $("widgetGrid");
  let dragged = null;

  grid.addEventListener("dragstart",e => {
    const w = e.target.closest(".widget");
    if (!organizing || !w) return;
    dragged = w;
    w.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
  });

  grid.addEventListener("dragend",() => {
    if (dragged) dragged.classList.remove("dragging");
    dragged = null;
    data.widgetOrder = [...grid.querySelectorAll(".widget")].map(w => w.dataset.widget);
    save();
  });

  grid.addEventListener("dragover",e => {
    if (!organizing || !dragged) return;
    e.preventDefault();

    const after = [...grid.querySelectorAll(".widget:not(.dragging)")].find(el => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height/2;
    });

    if (after) grid.insertBefore(dragged,after);
    else grid.append(dragged);
  });
}

function report() {
  const done = Object.values(data.checks).reduce((s,a) => s+a.length,0);
  const monday = shiftDate(todayISO(),-((new Date(`${todayISO()}T12:00:00`).getDay()+6)%7));
  if (weekPercent() >= 80 && !data.weeklyRewards.includes(monday)) {
    data.weeklyRewards.push(monday);
    awardPoints(50,"Bilan hebdomadaire réussi");
    save();
    toast("Bilan réussi : +50 points !");
  }

  const msg = `BILAN MYDAY — ${new Date().toLocaleDateString("fr-FR")}

Progression de la semaine : ${weekPercent()} %
Jours de série : ${streak()}
Routines cochées au total : ${done}
Objectifs : ${data.goals.length}
Notes : ${data.notes.length}

Continue à avancer à ton rythme !`;

  alert(msg);
}

/* CLICS ET BOUTONS */

document.addEventListener("click",e => {
  const page = e.target.closest("[data-page]");
  if (page) {
    go(page.dataset.page);
    return;
  }

  const quickBtn = e.target.closest("[data-quick]");
  if (quickBtn) {
    quick(quickBtn.dataset.quick);
    return;
  }

  const detail = e.target.closest("[data-detail]");
  if (detail) {
    showDetail(detail.dataset.detail);
    return;
  }

  const close = e.target.closest("[data-close]");
  if (close) {
    closeDialog(close.dataset.close);
    return;
  }

  const check = e.target.closest("[data-check]");
  if (check) {
    toggleRoutine(check.dataset.check);
    return;
  }

  const edit = e.target.closest("[data-edit-routine]");
  if (edit) {
    openRoutine(edit.dataset.editRoutine);
    return;
  }

  const del = e.target.closest("[data-delete-routine]");
  if (del && confirm("Supprimer cette tâche ?")) {
    data.routines = data.routines.filter(r => r.id !== del.dataset.deleteRoutine);
    Object.values(data.checks).forEach(a => {
      const i = a.indexOf(del.dataset.deleteRoutine);
      if (i >= 0) a.splice(i,1);
    });
    save();
    renderAll();
    toast("Tâche supprimée.");
    return;
  }

  const ev = e.target.closest("[data-delete-event]");
  if (ev) {
    data.events = data.events.filter(x => x.id !== ev.dataset.deleteEvent);
    save();
    renderCalendar();
    return;
  }

  const gc = e.target.closest("[data-goal-change]");
  if (gc) {
    const g = data.goals.find(x => x.id === gc.dataset.goalChange);
    if (g) {
      g.value = Math.max(0,Math.min(g.target,g.value+Number(gc.dataset.delta)));
      save();
      renderGoals();
      renderDashboard();
    }
    return;
  }

  const gd = e.target.closest("[data-goal-delete]");
  if (gd && confirm("Supprimer cet objectif ?")) {
    data.goals = data.goals.filter(g => g.id !== gd.dataset.goalDelete);
    save();
    renderGoals();
    return;
  }

  const en = e.target.closest("[data-go-page]");
  if (en) {
    go(en.dataset.goPage);
    return;
  }

  const editN = e.target.closest("[data-edit-note]");
  if (editN) {
    const n = data.notes.find(x => x.id === editN.dataset.editNote);
    if (n) {
      editingNoteId = n.id;
      $("noteTitle").value = n.title;
      $("noteText").value = n.text;
      go("notes");
    }
    return;
  }

  const delN = e.target.closest("[data-delete-note]");
  if (delN) {
    data.notes = data.notes.filter(n => n.id !== delN.dataset.deleteNote);
    save();
    renderNotes();
    return;
  }
});

/* ÉVÉNEMENTS DES FORMULAIRES */

$("mobileMenu").addEventListener("click",() => {
  $("sidebar").classList.toggle("open");
});

$("customizeBtn").addEventListener("click",() => {
  organizing = !organizing;
  $("widgetToolbar").classList.toggle("hidden",!organizing);
  renderWidgetOrder();
});

$("doneOrganizing").addEventListener("click",() => {
  organizing = false;
  $("widgetToolbar").classList.add("hidden");
  renderWidgetOrder();
  save();
});

$("widgetGrid").addEventListener("contextmenu",e => {
  const w = e.target.closest(".widget");
  if (!w) return;
  e.preventDefault();

  const id = w.dataset.widget;
  data.widgetSizes[id] = data.widgetSizes[id] === "large" ? "small" : "large";
  save();
  renderWidgetOrder();
  toast("Taille du widget modifiée.");
});

$("addRoutineBtn").addEventListener("click",newRoutine);
$("routineFilter").addEventListener("change",renderRoutines);

$("routineForm").addEventListener("submit",e => {
  e.preventDefault();

  const id = $("routineId").value;
  const obj = {
    id:id || uid(),
    name:$("routineName").value.trim(),
    category:$("routineCategory").value,
    importance:$("routineImportance").value,
    repeat:$("routineRepeat").value,
    time:$("routineTime").value,
    date:$("routineDate").value || todayISO()
  };

  if (!obj.name) return;

  const idx = data.routines.findIndex(r => r.id === id);

  if (idx >= 0) {
    data.routines[idx] = obj;
  } else {
    data.routines.push(obj);
    addHistory(`Nouvelle routine : ${obj.name}`,"routine");
  }

  save();
  closeDialog("routineDialog");
  renderAll();
  if (currentPage === "routines") renderRoutines();
  toast("Routine enregistrée !");
});

$("sleepForm").addEventListener("submit",e => {
  e.preventDefault();

  const obj = {
    id:uid(),
    date:$("sleepDate").value,
    hours:Number($("sleepHoursInput").value),
    quality:Number($("sleepQuality").value)
  };

  data.sleep = data.sleep.filter(x => x.date !== obj.date);
  data.sleep.push(obj);

  addHistory(`Sommeil enregistré : ${fmtHours(obj.hours)} h`,"sleep");
  save();
  closeDialog("sleepDialog");
  renderAll();
  if (currentPage === "detail") showDetail("sleep");
  toast("Sommeil enregistré !");
});

$("activityForm").addEventListener("submit",e => {
  e.preventDefault();

  const type = $("activityType").value;
  const obj = {
    id:uid(),
    type,
    date:$("activityDate").value,
    minutes:Number($("activityMinutes").value),
    label:$("activityLabel").value.trim()
  };

  data.activities.push(obj);
  addHistory(`${type==="sport"?"Sport":"Temps d'écran"} enregistré : ${fmtMinutes(obj.minutes)}`);

  save();
  closeDialog("activityDialog");
  renderAll();

  if (currentPage === "detail") showDetail(type);
  toast("Donnée enregistrée !");
});

$("addEventBtn").addEventListener("click",() => {
  $("eventDate").value = todayISO();
  openDialog("eventDialog");
});

$("eventForm").addEventListener("submit",e => {
  e.preventDefault();

  data.events.push({
    id:uid(),
    title:$("eventTitle").value.trim(),
    date:$("eventDate").value,
    time:$("eventTime").value,
    category:$("eventCategory").value
  });

  addHistory(`Événement ajouté : ${$("eventTitle").value}`);
  save();
  closeDialog("eventDialog");
  renderCalendar();
  toast("Événement ajouté !");
});

$("prevMonth").addEventListener("click",() => {
  calendarDate.setMonth(calendarDate.getMonth()-1);
  renderCalendar();
});

$("nextMonth").addEventListener("click",() => {
  calendarDate.setMonth(calendarDate.getMonth()+1);
  renderCalendar();
});

$("todayMonth").addEventListener("click",() => {
  calendarDate = new Date();
  renderCalendar();
});

$("addGoalBtn").addEventListener("click",() => openDialog("goalDialog"));

$("goalForm").addEventListener("submit",e => {
  e.preventDefault();

  const g = {
    id:uid(),
    name:$("goalName").value.trim(),
    target:Number($("goalTarget").value),
    unit:$("goalUnit").value.trim(),
    value:0
  };

  data.goals.push(g);
  addHistory(`Objectif créé : ${g.name}`);
  save();
  closeDialog("goalDialog");
  renderGoals();
  renderDashboard();
  toast("Objectif créé !");
});

$("saveNoteBtn").addEventListener("click",() => {
  const title = $("noteTitle").value.trim();
  const text = $("noteText").value.trim();

  if (!title && !text) {
    toast("Écris quelque chose avant d'enregistrer.");
    return;
  }

  if (editingNoteId) {
    const n = data.notes.find(x => x.id === editingNoteId);
    if (n) {
      n.title = title;
      n.text = text;
      n.date = todayISO();
    }
  } else {
    data.notes.unshift({id:uid(),title,text,date:todayISO()});
  }

  editingNoteId = null;
  $("noteTitle").value = "";
  $("noteText").value = "";

  addHistory("Note personnelle enregistrée");
  save();
  renderNotes();
  renderDashboard();
  toast("Note enregistrée !");
});

$("profileForm").addEventListener("submit",e => {
  e.preventDefault();

  data.username = $("profileName").value.trim() || "Mon espace";
  data.accent = $("accentColor").value;

  save();
  renderProfile();
  renderDashboard();
  toast("Profil mis à jour !");
});

$("exportData").addEventListener("click",() => {
  const blob = new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "myday-sauvegarde.json";
  a.click();

  URL.revokeObjectURL(url);
});

$("importData").addEventListener("change",async e => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const imported = JSON.parse(await file.text());
    if (!imported || !Array.isArray(imported.routines)) throw new Error();

    data = {...emptyData(),...imported};
    normalizeData();
    save();
    renderAll();
    toast("Sauvegarde importée !");
  } catch {
    toast("Fichier de sauvegarde invalide.");
  }

  e.target.value = "";
});

$("resetData").addEventListener("click",() => {
  if (confirm("Réinitialiser toutes les données de MYDAY ? Pense à exporter une sauvegarde avant.")) {
    data = emptyData();
    save();
    renderAll();
    go("dashboard");
    toast("MYDAY a été réinitialisé.");
  }
});

$("weeklyReportBtn").addEventListener("click",report);
$("backFromDetail").addEventListener("click",() => go("dashboard"));

/* MYDAY V4 — SKINS, BOUTIQUE ET POINTS */


const skinCatalog = [
  // SKINS DE DÉPART
  {
    id: "default",
    name: "Nova",
    face: "🌙",
    price: 0,
    level: 1,
    rarity: "Commun"
  },
  {
    id: "fox",
    name: "Renard",
    face: "🦊",
    price: 80,
    level: 1,
    rarity: "Commun"
  },
  {
    id: "ghost",
    name: "Fantôme",
    face: "👻",
    price: 120,
    level: 1,
    rarity: "Rare"
  },
  {
    id: "cat",
    name: "Chat astral",
    face: "🐱",
    price: 160,
    level: 1,
    rarity: "Rare"
  },

  // SKINS NIVEAU 2
  {
    id: "dragon",
    name: "Dragon",
    face: "🐉",
    price: 220,
    level: 2,
    rarity: "Épique"
  },
  {
    id: "robot",
    name: "Robot",
    face: "🤖",
    price: 200,
    level: 2,
    rarity: "Rare"
  },
  {
    id: "phoenix",
    name: "Phénix",
    face: "🔥",
    price: 280,
    level: 2,
    rarity: "Épique"
  },
  {
    id: "alien",
    name: "Alien",
    face: "👽",
    price: 300,
    level: 2,
    rarity: "Légendaire"
  },

  // SKINS NIVEAU 3
  {
    id: "tiger",
    name: "Tigre",
    face: "🐯",
    price: 350,
    level: 3,
    rarity: "Épique"
  },
  {
    id: "crown",
    name: "Roi",
    face: "👑",
    price: 450,
    level: 3,
    rarity: "Légendaire"
  },
  {
    id: "diamond",
    name: "Diamant",
    face: "💎",
    price: 400,
    level: 3,
    rarity: "Épique"
  },
  {
    id: "unicorn",
    name: "Licorne cosmique",
    face: "🦄",
    price: 500,
    level: 3,
    rarity: "Légendaire"
  }
];


function awardPoints(amount, reason) {
  data.points = Math.max(0, Number(data.points || 0) + amount);
  data.totalXP = Math.max(0, Number(data.totalXP || 0) + amount);
  addHistory(`${reason} : +${amount} points`,"reward");
}

function renderSkinChoices() {
  const host = $("skinChoices");
  if (!host) return;

  const ownedSkins = skinCatalog
    .filter(s => data.ownedSkins.includes(s.id))
    .sort((a, b) => {
      const rarityOrder = {
        "Légendaire": 4,
        "Épique": 3,
        "Rare": 2,
        "Commun": 1
      };

      return rarityOrder[b.rarity] - rarityOrder[a.rarity];
    });


  const summary = $("skinRaritySummary");

  if (summary) {
    const rarities = [
      { name: "Commun", color: "commun" },
      { name: "Rare", color: "rare" },
      { name: "Épique", color: "épique" },
      { name: "Légendaire", color: "légendaire" }
    ];

    summary.innerHTML = rarities.map(r => {
      const count = ownedSkins.filter(s => s.rarity === r.name).length;

      return `
        <div class="rarity-count rarity-${r.color}">
          <strong>${count}</strong>
          <span>${r.name}</span>
        </div>
      `;
    }).join("");
  }


  host.innerHTML = ownedSkins.map(s => `
    <article class="shop-item rarity-${s.rarity.toLowerCase()} profile-skin-card
      ${data.skin === s.id ? "profile-skin-selected" : ""}"
      data-profile-skin="${s.id}">

   <div class="shop-art">
  <span>${s.face}</span>
</div>

      <div class="skin-card-info">
        <span class="skin-rarity">${s.rarity}</span>
        <h4>${s.name}</h4>
      </div>

      ${data.skin !== s.id ? `
  <div class="profile-skin-status">
    Dans ma collection
  </div>
` : ""}

      ${data.skin !== s.id ? `
  <button type="button"
    class="btn btn-primary"
    data-select-skin="${s.id}">
    Équiper
  </button>
` : ""}

    </article>
  `).join("");
}



function getShopLevel(days) {
  if (days >= 14) {
    return 3 + Math.floor((days - 14) / 30);
  }

  if (days >= 7) return 2;

  return 1;
}

let showAllSkins = false;


function renderShop() {
  if (!$("shopItems")) return;

  const points = Number(data.points || 0);
  const streakDays = streak();
  const level = getShopLevel(streakDays);

  let nextLevelDays;

  if (level === 1) {
    nextLevelDays = 7;
  } else if (level === 2) {
    nextLevelDays = 14;
  } else {
    nextLevelDays = 14 + (level - 2) * 30;
  }

  $("shopPoints").textContent = points;
  $("shopLevel").textContent = `Niveau ${level}`;

  if (streakDays >= nextLevelDays) {
    $("shopXP").textContent = `${streakDays} jours de série`;
  } else {
    $("shopXP").textContent =
      `${streakDays} jours · ${nextLevelDays - streakDays} avant le niveau ${level + 1}`;
  }

  $("shieldCount").textContent = Number(data.shields || 0);

    // SKINS DISPONIBLES SELON LE NIVEAU
  const allSkins = skinCatalog.filter(s =>
    s.id !== "default" && !data.ownedSkins.includes(s.id)
  );

  const visibleSkins = showAllSkins
    ? allSkins
    : allSkins.slice(0, 4);

  $("shopItems").innerHTML = visibleSkins.map(s => {
    const locked = s.level > level;

    return `
      <article class="shop-item rarity-${s.rarity.toLowerCase()} ${locked ? "locked" : ""}"
        data-preview-skin="${s.id}"
        style="cursor: pointer;">

        <div class="shop-art">
          <span>${s.face}</span>
        </div>

        <div class="skin-card-info">
          <span class="skin-rarity">${s.rarity}</span>
          <h4>${s.name}</h4>
        </div>

        <strong>✦ ${s.price} points</strong>

        <button class="btn btn-primary"
          ${locked ? "disabled" : ""}
          data-buy-skin="${s.id}">
          ${locked ? `🔒 Niveau ${s.level} requis` : "Acheter"}
        </button>

      </article>
    `;
  }).join("");

// BOUTON VOIR PLUS
if (allSkins.length > 4) {
  $("shopItems").innerHTML += `
    <div class="shop-more-container">
      <button class="btn btn-secondary shop-more-btn" id="showMoreSkins">
        ${showAllSkins ? "Voir moins ↑" : "Voir plus ↓"}
      </button>
    </div>
  `;

  $("showMoreSkins").addEventListener("click", () => {
    showAllSkins = !showAllSkins;
    renderShop();
  });
}

  // GEL DE SÉRIE
  const shieldOwned = Number(data.shields || 0);

  $("shopSpecials").innerHTML = `<article class="shop-item shop-gel-card">
    <div class="shop-art">🧊</div>
    <h4>Gel de série</h4>
    <p>Protège automatiquement une journée manquée lorsque tu reprends tes routines.</p>
    <span class="shop-price">✦ 100 points</span>
    <button class="btn btn-primary" data-buy-shield>Obtenir un gel</button>
  </article>`;
}



function buySkin(id) {
  const skin = skinCatalog.find(s => s.id === id);
  if (!skin || data.ownedSkins.includes(id)) return;

  if (Number(data.points || 0) < skin.price) {
    toast("Tu n'as pas encore assez de points.");
    return;
  }

  data.points -= skin.price;
  data.ownedSkins.push(id);
  data.skin = id;

  addHistory(`Skin débloqué : ${skin.name}`, "reward");

  save();
  renderAll();
  renderShop();
  renderProfile();

  showSkinUnlock(skin);

  toast(`${skin.name} débloqué et équipé !`);
}

function showSkinUnlock(skin) {
  const overlay = document.createElement("div");
  overlay.className = "skin-unlock-overlay";

  overlay.innerHTML = `
    <div class="skin-unlock-content" data-rarity="${skin.rarity}">
      <button class="unlock-close" aria-label="Fermer">✕</button>

      <div class="unlock-stars">✦ ✧ ✦</div>
      <div class="unlock-skin">${skin.face}</div>
      <div class="unlock-title">SKIN DÉBLOQUÉ !</div>
      <h2>${skin.name}</h2>
      <span class="unlock-rarity">${skin.rarity}</span>
      <div class="unlock-subtitle">
        Nouveau skin ajouté à ta collection !
      </div>

      <button class="unlock-continue">Continuer</button>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector(".unlock-close").onclick = () => {
    overlay.remove();
  };

  overlay.querySelector(".unlock-continue").onclick = () => {
    overlay.remove();
  };
}

/* INITIALISATION */

setupDrag();

// Actions de la boutique et sélection des skins
document.addEventListener("click", e => {

  // PRÉVISUALISATION DES SKINS
  const preview = e.target.closest("[data-preview-skin]");
  if (preview && !e.target.closest("button")) {
    previewSkin(preview.dataset.previewSkin);
    return;
  }

  // ACHAT DES SKINS
  const buy = e.target.closest("[data-buy-skin]");
  if (buy) {
    buySkin(buy.dataset.buySkin);
    return;
  }

  // ACHAT DU GEL
  if (e.target.closest("[data-buy-shield]")) {
    if (Number(data.points || 0) < 100) {
      toast("Il te faut 100 points pour acheter un gel.");
      return;
    }

    data.points -= 100;
    data.shields = Number(data.shields || 0) + 1;
    addHistory("Gel de série acheté", "reward");
    save();
    renderShop();
    toast("Gel de série ajouté à ton inventaire !");
    return;
  }

  // SÉLECTION DES SKINS
const choose = e.target.closest("[data-select-skin]");
if (choose) {
  const id = choose.dataset.selectSkin;

  if (data.ownedSkins.includes(id)) {
    data.skin = id;
    save();
    renderProfile();
    renderDashboard();

    const card = document.querySelector(
      `[data-profile-skin="${id}"]`
    );

    if (card) {
      card.classList.remove("skin-equip-animation");
      void card.offsetWidth;
      card.classList.add("skin-equip-animation");
    }

    toast("Skin équipé !");
  }
}

});

document.querySelectorAll(".dialog").forEach(d => {
  d.addEventListener("click",e => {
    if (e.target === d) closeDialog(d.id);
  });
});

$("sleepDate").value = todayISO();
$("activityDate").value = todayISO();
$("eventDate").value = todayISO();

renderAll();

function previewSkin(id) {
  

  const skin = skinCatalog.find(s => s.id === id);
  if (!skin) return;

  const level = getShopLevel(streak());
  const owned = data.ownedSkins.includes(id);
  const locked = skin.level > level;

  const overlay = document.createElement("div");
  overlay.className = "skin-preview-overlay";

 overlay.innerHTML = `
  <div class="skin-preview">
    <button class="skin-preview-close">✕</button>

    <div class="skin-preview-art">${skin.face}</div>

    <span class="skin-rarity">${skin.rarity}</span>

    <h2>${skin.name}</h2>

    <div class="skin-preview-level">
      ⭐ Niveau ${skin.level}
    </div>

    <div class="skin-preview-price ${owned ? "unlocked" : ""}">
      ${owned ? "✓ Débloqué" : `💎 ${skin.price} points`}
    </div>

    ${locked ? `<p class="skin-preview-locked">🔒 Niveau ${skin.level} requis pour acheter</p>` : ""}

    ${!owned && !locked ? `
      <button class="btn btn-primary skin-preview-buy" data-preview-buy="${skin.id}">
        Acheter ce skin
      </button>
    ` : ""}
  </div>
`;

  overlay.querySelector(".skin-preview").dataset.rarity = skin.rarity;
  document.body.appendChild(overlay);

  overlay.querySelector(".skin-preview-close").onclick = () => overlay.remove();
  overlay.onclick = (e) => {
    if (e.target === overlay) overlay.remove();
  };

  const buyButton = overlay.querySelector("[data-preview-buy]");
  if (buyButton) {
    buyButton.onclick = () => {
      overlay.remove();
      buySkin(id);
    };
  }
}
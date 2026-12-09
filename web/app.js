const CDN = "https://www.gstatic.com/firebasejs/11.0.2";
const { initializeApp } = await import(`${CDN}/firebase-app.js`);
const { getAuth, signInAnonymously, onAuthStateChanged } = await import(`${CDN}/firebase-auth.js`);
const {
  getFirestore, collection, addDoc, doc, setDoc, updateDoc, deleteDoc,
  query, where, onSnapshot, serverTimestamp, arrayUnion,
} = await import(`${CDN}/firebase-firestore.js`);
const { getMessaging, getToken, onMessage, isSupported } = await import(`${CDN}/firebase-messaging.js`);

const app = initializeApp(self.FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtTime = (t) => `${t.slice(0, 2)}:${t.slice(2)}`;
const WEEK = "일월화수목금토";
const fmtDate = (d) => {
  const dt = new Date(d + "T00:00:00");
  return `${dt.getMonth() + 1}/${dt.getDate()}(${WEEK[dt.getDay()]})`;
};
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

// ---------- 로그인 (익명) ----------
const user = await new Promise((resolve) => {
  onAuthStateChanged(auth, (u) => {
    if (u) resolve(u);
    else signInAnonymously(auth).catch((e) => {
      toast("로그인 실패: " + e.code);
      $("watchList").innerHTML = `<p class="muted empty">로그인에 실패했어요 (${esc(e.code)}). 초기 설정이 끝났는지 확인해 주세요.</p>`;
    });
  });
});

// ---------- 푸시 알림 ----------
let messaging = null;
let swReg = null;

async function setupPush(ask) {
  const btn = $("pushBtn");
  const note = $("pushNotice");
  if (!("Notification" in window) || !(await isSupported())) {
    note.hidden = false;
    note.textContent = "이 브라우저는 푸시 알림을 지원하지 않아요. 안드로이드 크롬에서 열어 주세요.";
    return false;
  }
  if (Notification.permission === "denied") {
    note.hidden = false;
    note.textContent = "알림이 차단돼 있어요. 크롬 주소창 왼쪽 아이콘 → 권한 → 알림을 허용해 주세요.";
    btn.hidden = true;
    return false;
  }
  if (Notification.permission !== "granted") {
    btn.hidden = false;
    if (!ask) return false;
    const p = await Notification.requestPermission();
    if (p !== "granted") {
      toast("알림을 허용해야 빈자리 소식을 받을 수 있어요");
      return setupPush(false);
    }
  }
  btn.hidden = true;
  note.hidden = true;
  try {
    swReg = swReg || (await navigator.serviceWorker.register("./firebase-messaging-sw.js"));
    messaging = messaging || getMessaging(app);
    const token = await getToken(messaging, { serviceWorkerRegistration: swReg });
    if (token && store.get(`pushToken:${user.uid}`) !== token) {
      await setDoc(doc(db, "users", user.uid), { tokens: arrayUnion(token), updatedAt: serverTimestamp() }, { merge: true });
      store.set(`pushToken:${user.uid}`, token);
    }
    return true;
  } catch (e) {
    console.error(e);
    note.hidden = false;
    note.textContent = "알림 등록에 실패했어요: " + e.message;
    return false;
  }
}

$("pushBtn").addEventListener("click", async () => {
  if (await setupPush(true)) toast("알림이 켜졌어요");
});
setupPush(false).then(() => {
  if (messaging) {
    onMessage(messaging, (p) => {
      const d = p.data || {};
      swReg?.showNotification(d.title || "빈자리 알림", { body: d.body, tag: d.tag, icon: "./icon-192.png", data: { url: d.url } });
      toast(d.title || "빈자리 알림");
    });
  }
});

// ---------- 터미널 선택 ----------
let T = { t: {}, deps: [], arr: {} };
const term = (code) => ({ code, name: T.t[code]?.[0] || code, area: T.t[code]?.[1] || "" });
let depList = [];
let arrList = [];
let dep = store.get("lastDep");
let arr = null;

function makePicker(input, box, getList, onPick) {
  function render() {
    const q = input.value.trim();
    const list = getList();
    const hits = (q ? list.filter((t) => t.name.includes(q) || t.area.includes(q)) : list).slice(0, 80);
    box.innerHTML = hits.length
      ? hits.map((t, i) => `<button type="button" data-i="${i}"><span>${esc(t.name)}</span><small>${esc(t.area)}</small></button>`).join("")
      : `<div class="muted" style="padding:10px">검색 결과가 없어요</div>`;
    box._hits = hits;
    box.classList.add("open");
  }
  input.addEventListener("focus", () => { input.select(); render(); });
  input.addEventListener("input", render);
  box.addEventListener("mousedown", (e) => e.preventDefault());
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const t = box._hits[Number(b.dataset.i)];
    input.value = t.name;
    box.classList.remove("open");
    input.blur();
    onPick(t);
  });
  input.addEventListener("blur", () => setTimeout(() => box.classList.remove("open"), 120));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && box._hits?.length) {
      e.preventDefault();
      box.querySelector("button[data-i]")?.click();
    }
  });
}

function loadArrivals() {
  arrList = (T.arr[dep.code] || []).map(term).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const input = $("arrInput");
  input.disabled = !arrList.length;
  input.placeholder = arrList.length ? "터미널 검색" : "갈 수 있는 곳이 없어요";
}

function updateRegisterBtn() {
  const ok = dep && arr && $("dateInput").value && $("fromInput").value <= $("untilInput").value;
  $("registerBtn").disabled = !ok;
}

makePicker($("depInput"), $("depOptions"), () => depList, (t) => {
  dep = t;
  store.set("lastDep", t);
  arr = null;
  $("arrInput").value = "";
  loadArrivals();
  updateRegisterBtn();
  $("arrInput").focus();
});
makePicker($("arrInput"), $("arrOptions"), () => arrList, (t) => {
  arr = t;
  updateRegisterBtn();
});

$("swapBtn").addEventListener("click", () => {
  if (!dep || !arr) return;
  const oldDep = dep;
  dep = arr;
  $("depInput").value = dep.name;
  store.set("lastDep", dep);
  loadArrivals();
  arr = arrList.find((t) => t.code === oldDep.code) || null;
  $("arrInput").value = arr ? arr.name : "";
  if (!arr) toast(`${dep.name}에서 ${oldDep.name}로 가는 시외버스는 없어요`);
  updateRegisterBtn();
});

// 날짜·시간
const pad = (n) => String(n).padStart(2, "0");
// 버스 시간표가 한국 시간 기준이라 오늘 날짜도 한국 시간으로
const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
$("dateInput").min = todayStr;
$("dateInput").value = todayStr;
const slots = [];
for (let h = 0; h < 24; h++) for (const m of [0, 30]) slots.push(pad(h) + pad(m));
$("fromInput").innerHTML = slots.map((s) => `<option value="${s}">${fmtTime(s)}</option>`).join("");
$("untilInput").innerHTML = [...slots.slice(1), "2359"].map((s) => `<option value="${s}">${fmtTime(s)}</option>`).join("");
$("fromInput").value = "0000";
$("untilInput").value = "2359";
for (const id of ["dateInput", "fromInput", "untilInput"]) $(id).addEventListener("change", updateRegisterBtn);

(async () => {
  try {
    T = await (await fetch("data/terminals.json", { cache: "no-cache" })).json();
    depList = T.deps.map(term).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  } catch {
    toast("터미널 목록을 못 불러왔어요");
  }
  if (dep && T.t[dep.code]) {
    $("depInput").value = dep.name;
    loadArrivals();
  }
})();

// ---------- 등록 ----------
$("registerBtn").addEventListener("click", async () => {
  const from = $("fromInput").value;
  const until = $("untilInput").value;
  const date = $("dateInput").value;
  if (from > until) return toast("시간 범위를 확인해 줘");
  const btn = $("registerBtn");
  btn.disabled = true;
  const pushOk = await setupPush(true);
  if (!pushOk) toast("알림이 꺼져 있으면 푸시를 못 받아요");
  try {
    await addDoc(collection(db, "watches"), {
      uid: user.uid,
      dep: { code: dep.code, name: dep.name },
      arr: { code: arr.code, name: arr.name },
      date, from, until,
      minSeats: Number($("minSeats").value),
      active: true,
      createdAt: serverTimestamp(),
    });
    toast("등록 완료! 몇 분 안에 첫 확인이 돌아가");
  } catch (e) {
    toast("등록 실패: " + e.message);
  } finally {
    updateRegisterBtn();
  }
});

// ---------- 내 알림 ----------
function ago(ts) {
  if (!ts) return "첫 확인 대기 중 (최대 10분쯤)";
  const s = Math.round((Date.now() - ts.toMillis()) / 1000);
  if (s < 60) return "방금 확인";
  if (s < 3600) return `${Math.floor(s / 60)}분 전 확인`;
  return `${Math.floor(s / 3600)}시간 전 확인`;
}

let watches = [];
const editing = new Set(); // 버스 고르는 중인 알림
function renderWatches() {
  const box = $("watchList");
  if (!watches.length) {
    box.innerHTML = `<p class="muted empty">아직 등록한 알림이 없어요.</p>`;
    return;
  }
  box.innerHTML = watches
    .map(({ id, w }) => {
      const ended = w.endedReason === "departed";
      const need = w.minSeats || 1;
      const buses = w.buses || [];
      const picked = new Set(Array.isArray(w.picked) ? w.picked : []);
      const isEditing = editing.has(id) || (!picked.size && !ended);
      // 고른 버스가 있으면 그것만 보여주고 나머지는 숨김
      const shown = isEditing ? buses : buses.filter((b) => picked.has(b.key));
      const hidden = buses.length - shown.length;
      const chips = shown
        .map((b) => {
          const open = b.remain >= need;
          const sel = picked.has(b.key);
          return `<button type="button" class="chip${open ? " open" : ""}${sel ? " picked" : ""}" data-key="${esc(b.key)}"${ended ? " disabled" : ""}>${sel ? "✓ " : ""}${fmtTime(b.time)} ${esc(b.grade)} · ${b.remain > 0 ? b.remain + "석" : "매진"}</button>`;
        })
        .join("");
      let hint = "";
      if (!buses.length) {
        hint = w.lastCheckedAt ? "이 시간대에 예매 가능한 버스가 없어요" : "";
      } else if (ended) {
        hint = "";
      } else if (isEditing && !picked.size) {
        hint = `알림 받을 버스만 눌러서 골라줘. 안 고르면 이 시간대 ${buses.length}대 전부 알려줘.`;
      } else if (isEditing) {
        hint = `${picked.size}대 골랐어. <button type="button" class="link" data-act="done">완료</button>`;
      } else {
        hint = `고른 ${picked.size}대만 알려줘${hidden ? ` · 나머지 ${hidden}대 숨김` : ""} · <button type="button" class="link" data-act="edit">다시 고르기</button>`;
      }
      const status = ended ? "출발 완료" : !w.active ? "일시정지" : w.lastError ? `⚠️ ${esc(w.lastError)}` : ago(w.lastCheckedAt);
      return `<div class="watch${ended || !w.active ? " ended" : ""}" data-id="${id}">
        <div class="head">
          <span class="route">${fmtDate(w.date)} ${esc(w.dep.name)} → ${esc(w.arr.name)}</span>
          <span class="muted">${need}석+</span>
        </div>
        <div class="muted">${fmtTime(w.from)} ~ ${fmtTime(w.until)} 출발</div>
        <div class="chips">${chips}</div>
        ${hint ? `<div class="muted hint">${hint}</div>` : ""}
        <div class="head">
          <span class="muted">${status}${w.notifyCount ? ` · 알림 ${w.notifyCount}회` : ""}</span>
          <span class="actions">
            ${ended ? "" : `<button class="btn small ghost pill-btn" data-act="toggle">${w.active ? "멈춤" : "재개"}</button>`}
            <button class="btn small ghost pill-btn" data-act="delete">삭제</button>
          </span>
        </div>
      </div>`;
    })
    .join("");
}

$("watchList").addEventListener("click", async (e) => {
  const card = e.target.closest(".watch");
  if (!card) return;
  const id = card.dataset.id;
  const item = watches.find((x) => x.id === id);

  // 버스 칩 누르기 = 알림 받을 버스 고르기/빼기
  const chip = e.target.closest("button.chip[data-key]");
  if (chip) {
    const key = chip.dataset.key;
    const picked = new Set(Array.isArray(item.w.picked) ? item.w.picked : []);
    if (picked.has(key)) picked.delete(key);
    else picked.add(key);
    editing.add(id);
    item.w.picked = [...picked]; // 바로 화면에 반영
    renderWatches();
    try {
      await updateDoc(doc(db, "watches", id), { picked: [...picked] });
    } catch (err) {
      toast("저장 실패: " + err.message);
    }
    return;
  }

  const b = e.target.closest("button[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "edit") {
    editing.add(id);
    return renderWatches();
  }
  if (act === "done") {
    editing.delete(id);
    return renderWatches();
  }
  try {
    if (act === "delete") await deleteDoc(doc(db, "watches", id));
    else await updateDoc(doc(db, "watches", id), { active: !item.w.active });
  } catch (err) {
    toast(err.message);
  }
});

onSnapshot(
  query(collection(db, "watches"), where("uid", "==", user.uid)),
  (snap) => {
    watches = snap.docs
      .map((d) => ({ id: d.id, w: d.data() }))
      .sort((a, b) => (b.w.createdAt?.toMillis?.() ?? Infinity) - (a.w.createdAt?.toMillis?.() ?? Infinity));
    renderWatches();
  },
  (err) => {
    $("watchList").innerHTML = `<p class="muted empty">목록을 못 불러왔어요: ${esc(err.message)}</p>`;
  }
);
setInterval(renderWatches, 30 * 1000);

// GitHub Actions가 5분마다 실행: 등록된 알림의 잔여석을 확인하고, 자리가 새로 나면 푸시를 보낸다.
const { init } = require("./firebase");
const txbus = require("./txbus");

const { admin } = init({ required: false });
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;
const BOOKING_URL = "https://txbus.t-money.co.kr/main.do";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtTime = (t) => `${t.slice(0, 2)}:${t.slice(2)}`;

function nowKST() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((x) => [x.type, x.value])
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hhmm: p.hour + p.minute };
}

async function pushToUser(uid, data) {
  const ref = db.collection("users").doc(uid);
  const snap = await ref.get();
  const tokens = (snap.exists && snap.data().tokens) || [];
  if (!tokens.length) return 0;
  const res = await admin.messaging().sendEachForMulticast({
    tokens,
    data,
    webpush: { headers: { Urgency: "high", TTL: "900" } },
  });
  const dead = [];
  res.responses.forEach((r, i) => {
    const code = r.error?.code || "";
    if (code.includes("registration-token-not-registered") || code.includes("invalid-registration-token")) dead.push(tokens[i]);
  });
  if (dead.length) await ref.update({ tokens: FieldValue.arrayRemove(...dead) });
  return res.successCount;
}

async function main() {
  const { date: today, hhmm } = nowKST();
  const snap = await db.collection("watches").where("active", "==", true).get();
  console.log(`활성 알림 ${snap.size}개 (${today} ${hhmm} KST)`);
  if (snap.empty) return;

  // 같은 노선·날짜는 한 번만 조회
  const groups = new Map();
  for (const doc of snap.docs) {
    const w = doc.data();
    // 버스를 골라뒀으면 그중 마지막 버스, 아니면 시간대 끝이 지나면 종료
    const pickedTimes = (Array.isArray(w.picked) ? w.picked : []).map((k) => String(k).slice(0, 4)).sort();
    const lastTime = pickedTimes.length ? pickedTimes.at(-1) : w.until;
    if (w.date < today || (w.date === today && lastTime <= hhmm)) {
      await doc.ref.update({ active: false, endedReason: "departed" });
      continue;
    }
    const key = `${w.dep.code}|${w.arr.code}|${w.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ref: doc.ref, w });
  }

  for (const items of groups.values()) {
    const { w: first } = items[0];
    const isToday = first.date === today;
    let from = items.map((x) => x.w.from).sort()[0];
    if (isToday && from < hhmm) from = hhmm;
    const until = items.map((x) => x.w.until).sort().at(-1);

    let buses;
    try {
      buses = await txbus.schedule({
        dep: first.dep.code, arr: first.arr.code, depName: first.dep.name, arrName: first.arr.name,
        date: first.date, from, until,
      });
    } catch (e) {
      console.warn("조회 실패", first.dep.name, first.arr.name, first.date, e.message);
      for (const { ref } of items) await ref.update({ lastError: "조회 실패", lastCheckedAt: FieldValue.serverTimestamp() });
      continue;
    }

    for (const { ref, w } of items) {
      const need = Math.max(1, Number(w.minSeats) || 1);
      const inRange = buses.filter(
        (b) => b.time >= w.from && b.time <= w.until && (!isToday || b.time > hhmm) && b.status !== "unreserved"
      );
      const prevState = w.state || {};
      const state = {};
      const opened = [];
      // 사용자가 고른 버스가 있으면 그 버스만 알림. 안 골랐으면 시간대 전체
      const picked = Array.isArray(w.picked) && w.picked.length ? new Set(w.picked) : null;
      for (const b of inRange) {
        const remain = b.status === "open" ? b.remain : 0;
        state[b.key] = remain;
        if (picked && !picked.has(b.key)) continue;
        const prev = prevState[b.key] ?? 0;
        if (remain >= need && prev < need) opened.push({ ...b, remain });
      }
      const update = {
        state,
        buses: inRange.map(({ key, time, company, grade, remain, total, status }) => ({
          key, time, company, grade, remain: status === "open" ? remain : 0, total: total ?? null,
        })),
        lastCheckedAt: FieldValue.serverTimestamp(),
        lastError: null,
      };
      if (opened.length) {
        const md = `${Number(w.date.slice(5, 7))}/${Number(w.date.slice(8, 10))}`;
        const list = opened.map((b) => `${fmtTime(b.time)} ${b.grade} ${b.remain}석`).join(", ");
        const first = w.checkedOnce ? "🚌 빈자리 나왔어!" : "🚌 지금 자리 있는 버스가 있어";
        const sent = await pushToUser(w.uid, {
          title: `${first} ${w.dep.name}→${w.arr.name}`,
          body: `${md} ${list}`,
          url: BOOKING_URL,
          tag: ref.id,
        });
        update.lastNotifiedAt = FieldValue.serverTimestamp();
        update.notifyCount = FieldValue.increment(1);
        console.log("자리 남", ref.id, list, "푸시", sent);
      }
      update.checkedOnce = true;
      await ref.update(update);
    }
    await sleep(400); // 사이트 부담 줄이기
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

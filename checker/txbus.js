// 티머니 시외버스(txbus.t-money.co.kr) 조회 모듈
// 사람이 사이트에서 하는 "터미널 선택 → 배차 조회"와 같은 요청만 보낸다. 예매·결제는 하지 않는다.

const BASE = "https://txbus.t-money.co.kr";
const UA = "Mozilla/5.0 (compatible; bus-seat-alert/1.0; personal use)";

let session = { cookie: "", at: 0 };

async function getCookie(force = false) {
  if (!force && session.cookie && Date.now() - session.at < 10 * 60 * 1000) return session.cookie;
  const res = await fetch(`${BASE}/main.do`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie") || ""];
  const cookie = raw.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  await res.text();
  session = { cookie, at: Date.now() };
  return cookie;
}

async function post(path, params, { json = false } = {}) {
  const body = new URLSearchParams(params).toString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const cookie = await getCookie(attempt > 0);
    const res = await fetch(BASE + path, {
      method: "POST",
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Referer: `${BASE}/main.do`,
        Cookie: cookie,
        ...(json ? { "X-Requested-With": "XMLHttpRequest", Accept: "application/json" } : {}),
      },
      body,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      if (attempt === 0) continue;
      throw new Error(`txbus ${path} HTTP ${res.status}`);
    }
    const text = await res.text();
    if (json) {
      try {
        return JSON.parse(text);
      } catch {
        if (attempt === 0) continue;
        throw new Error(`txbus ${path} 응답 형식 오류`);
      }
    }
    return text;
  }
}

// pre 가 없으면 출발지 목록, 있으면 그 출발지에서 갈 수 있는 도착지 목록
async function terminals(pre = "") {
  const list = await post(
    "/otck/readTrmlList.do",
    { cty_Bus_Area_Cd: "", trml_Nm: "", pre_Trml_Cd: pre, rtnGbn: pre ? "02" : "01" },
    { json: true }
  );
  return (list || [])
    .filter((t) => t.trml_Nm && !t.trml_Nm.startsWith("기본"))
    .map((t) => ({ code: t.trml_Cd, name: t.trml_Nm, area: t.cty_Bus_Area_Nm || "" }));
}

const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// 배차 조회 결과 HTML → 버스 목록
function parseSchedule(html) {
  const buses = [];
  const rowRe = /<tr>\s*<td><div class="td_wrap1">(\d{2}):(\d{2})<\/div><\/td>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(html))) {
    const time = m[1] + m[2];
    const rest = m[3];
    const company = (rest.match(/<strong>([^<]+)<\/strong>/) || [])[1] || "";
    const tds = [...rest.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((x) => strip(x[1]));
    // tds: [운수사+소요, 등급, 어른, 아동, 중고생, 좌석]
    // 페이지에 모바일용 요약 표가 한 번 더 있어서(칸 3개) 그건 건너뛴다
    if (tds.length < 5) continue;
    const grade = tds[1] || "";
    const fare = tds[2] || "";
    const seat = rest.match(/(\d+)석<em><span>\/총<\/span>(\d+)석/);
    let status, remain = null, total = null;
    if (seat) {
      remain = Number(seat[1]);
      total = Number(seat[2]);
      status = remain > 0 ? "open" : "soldout";
    } else if (/btn_noseat|좌석 비지정/.test(rest)) {
      status = "unreserved"; // 온라인 예매 불가 노선
    } else if (/매진/.test(rest)) {
      status = "soldout";
      remain = 0;
    } else {
      status = "soldout"; // 예매 버튼이 없으면 예매 불가(매진)로 본다
      remain = 0;
    }
    buses.push({ key: `${time}|${company}|${grade}`, time, company, grade, fare, status, remain, total });
  }
  const next = html.match(/dwnPage\('D','\d+','(\d{8})','(\d{6})'\)/);
  return { buses, next: next ? { date: next[1], time: next[2] } : null };
}

// date: 'YYYY-MM-DD', from/until: 'HHMM'
async function schedule({ dep, arr, depName, arrName, date, from = "0000", until = "2359" }) {
  const ymd = date.replace(/-/g, "");
  const out = new Map();
  let cursor = { date: date, time: `${from.slice(0, 2)}:${from.slice(2)}` };
  for (let page = 0; page < 6; page++) {
    const html = await post("/otck/readAlcnList.do", {
      depr_Trml_Cd: dep,
      arvl_Trml_Cd: arr,
      depr_Trml_Nm: depName || "",
      arvl_Trml_Nm: arrName || "",
      depr_Dt: cursor.date,
      depr_Time: cursor.time,
      bef_Aft_Dvs: "D",
      req_Rec_Num: "10",
      ig: "1",
      im: "0",
      ic: "0",
      iv: "0",
    });
    const { buses, next } = parseSchedule(html);
    let added = 0;
    for (const b of buses) {
      if (b.time > until) continue;
      if (!out.has(b.key)) {
        out.set(b.key, b);
        added++;
      }
    }
    if (!next || next.date !== ymd || next.time.slice(0, 4) > until || added === 0) break;
    cursor = { date: next.date, time: next.time };
  }
  return [...out.values()].sort((a, b) => a.time.localeCompare(b.time));
}

module.exports = { terminals, schedule, parseSchedule };

// 전체 시외버스 터미널 목록과 출발지별 도착지 목록을 web/data/terminals.json으로 만든다.
const fs = require("fs");
const path = require("path");
const txbus = require("./txbus");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function arrivals(code) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await txbus.terminals(code);
    } catch (e) {
      await sleep(1500);
    }
  }
  console.warn("도착지 못 가져옴:", code);
  return null;
}

(async () => {
  const deps = await txbus.terminals();
  const t = {};
  const arr = {};
  for (const d of deps) t[d.code] = [d.name, d.area];
  let done = 0, failed = 0;
  const queue = [...deps];
  // 동시에 3개씩, 요청 사이 간격을 둬서 사이트 부담을 줄임
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (queue.length) {
        const d = queue.shift();
        const list = await arrivals(d.code);
        if (list === null) failed++;
        for (const a of list || []) if (!t[a.code]) t[a.code] = [a.name, a.area];
        if (list && list.length) arr[d.code] = list.map((a) => a.code);
        if (++done % 25 === 0) console.log(`${done}/${deps.length}`);
        await sleep(300);
      }
    })
  );
  if (failed > deps.length * 0.1) throw new Error(`실패가 너무 많아요 (${failed}개). 저장하지 않아요.`);
  const out = { updatedAt: new Date().toISOString(), t, deps: deps.map((d) => d.code).filter((c) => arr[c]), arr };
  const file = path.join(__dirname, "..", "web", "data", "terminals.json");
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  if (prev && JSON.stringify({ ...prev, updatedAt: 0 }) === JSON.stringify({ ...out, updatedAt: 0 })) {
    console.log("변경 없음");
    return;
  }
  fs.writeFileSync(file, JSON.stringify(out));
  console.log("저장:", Object.keys(t).length, "터미널,", out.deps.length, "출발지");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

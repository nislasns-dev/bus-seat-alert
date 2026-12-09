// 한 번만 실행: Firestore 데이터베이스 생성, 보안 규칙 적용, 익명 로그인 켜기
const fs = require("fs");
const path = require("path");
const { init } = require("./firebase");

const { admin, credential, projectId } = init();
const LOCATION = "asia-northeast3";

async function api(method, url, body) {
  const { access_token } = await credential.getAccessToken();
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", "x-goog-user-project": projectId },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

async function ensureFirestore() {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases`;
  const got = await api("GET", `${base}/(default)`);
  if (got.ok) return console.log(`✅ Firestore 있음 (${got.json.locationId})`);
  console.log("Firestore 데이터베이스 만드는 중…");
  const made = await api("POST", `${base}?databaseId=(default)`, { locationId: LOCATION, type: "FIRESTORE_NATIVE" });
  if (!made.ok) {
    throw new Error(
      `Firestore 생성 실패 (${made.status}). 콘솔에서 직접 만들어 주세요: ` +
        `https://console.firebase.google.com/project/${projectId}/firestore → 데이터베이스 만들기 → 위치 asia-northeast3(서울)\n${made.text.slice(0, 400)}`
    );
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    if ((await api("GET", `${base}/(default)`)).ok) return console.log("✅ Firestore 생성 완료");
  }
  throw new Error("Firestore 생성이 오래 걸려요. 몇 분 뒤 다시 실행해 주세요.");
}

async function releaseRules() {
  const src = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");
  await admin.securityRules().releaseFirestoreRulesetFromSource(src);
  console.log("✅ 보안 규칙 적용");
}

async function enableAnonymous() {
  const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${projectId}/config?updateMask=signIn.anonymous.enabled`;
  const res = await api("PATCH", url, { signIn: { anonymous: { enabled: true } } });
  if (!res.ok) {
    throw new Error(
      `익명 로그인 켜기 실패 (${res.status}). 콘솔에서 직접 켜 주세요: ` +
        `https://console.firebase.google.com/project/${projectId}/authentication/providers → 익명 → 사용 설정\n${res.text.slice(0, 400)}`
    );
  }
  console.log("✅ 익명 로그인 켜짐");
}

(async () => {
  const errors = [];
  for (const step of [ensureFirestore, releaseRules, enableAnonymous]) {
    try { await step(); } catch (e) { errors.push(e.message); console.error("❌", e.message); }
  }
  if (errors.length) process.exit(1);
  console.log("설정 끝! 이제 사이트에서 알림을 등록하면 돼요.");
})();

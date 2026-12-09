const admin = require("firebase-admin");

function init() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    console.error("FIREBASE_SERVICE_ACCOUNT 시크릿이 없어요. README의 설정 방법을 확인해 주세요.");
    process.exit(1);
  }
  let sa;
  try {
    sa = JSON.parse(raw);
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT 내용이 JSON이 아니에요. 키 파일 내용을 통째로 붙여넣어 주세요.");
    process.exit(1);
  }
  const credential = admin.credential.cert(sa);
  admin.initializeApp({ credential, projectId: sa.project_id });
  return { admin, credential, projectId: sa.project_id };
}

module.exports = { init };

const admin = require("firebase-admin");

function init({ required = true } = {}) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    const msg = "FIREBASE_SERVICE_ACCOUNT 시크릿이 없어요. README의 설정 방법을 확인해 주세요.";
    if (!required) {
      // 설정 전에는 5분마다 실패 메일이 쌓이지 않게 조용히 건너뜀
      console.log(`::notice::${msg} (설정 전이라 이번 확인은 건너뜀)`);
      process.exit(0);
    }
    console.error(msg);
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

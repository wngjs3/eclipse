// Stops early with a clear message when Node.js is too old.
// Tailwind CSS (via magic-string) needs require() of ES modules: Node 22.12+ (24 recommended).
const [major, minor] = process.versions.node.split(".").map(Number);
const ok = major > 22 || (major === 22 && minor >= 12);
if (!ok) {
  console.error(`
  ✖ Eclipse에는 Node.js 22.12 이상이 필요해요 (권장: 24). 지금 버전: v${process.versions.node}

  해결 방법 (macOS):
    1) https://nodejs.org 에서 LTS 설치 파일을 받아 설치하거나
       brew install node@24   (Homebrew 사용 시)
    2) 터미널을 새로 열고 node -v 로 버전을 확인한 뒤
    3) eclipse 폴더에서:  rm -rf node_modules .next && npm install && npm run dev
`);
  process.exit(1);
}

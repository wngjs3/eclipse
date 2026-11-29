# Eclipse

Eclipse는 PDF 논문을 내 컴퓨터에 모아두고, 읽으면서 AI로 설명·번역·요약·채팅을 쓰는 로컬 논문 리더입니다. AI는 **이 컴퓨터에 로그인된 `claude`(Claude Code) 또는 `codex`(Codex CLI)** 를 그대로 실행하므로 별도 API 키가 필요 없고, 각 구독 플랜 사용량으로 처리됩니다.

## 실행

```bash
npm install
npm run dev
```

브라우저에서 http://127.0.0.1:3000 을 엽니다.

필요한 것:

- Node.js 24+
- 이 컴퓨터에 설치된 Claude Code 또는 Codex 중 하나 이상
  - Claude Code: `npm install -g @anthropic-ai/claude-code`
  - Codex: `npm install -g @openai/codex`

## AI 연동

우측 상단 **AI 연동**(또는 **연동 필요**)을 누르면 연동 창이 열립니다. 터미널에서 따로 로그인할 필요는 없어요.

- **연동하기**: CLI의 공식 로그인 창이 브라우저에 열려요. 로그인을 마치면 자동으로 "연동됨"으로 바뀝니다.
  - 브라우저가 안 열리면 **로그인 페이지 열기**를 누르세요.
  - Claude가 코드를 보여주면 입력칸에 붙여넣으면 됩니다.
  - Codex는 **코드로 연동**(기기 코드 방식)도 있어요.
- **연동 해제**: 이 컴퓨터의 해당 CLI 로그인을 해제합니다.
- **상태 표시**: 초록 점 = 연동됨, 노란 점 = 연동 필요, 빨간 점 = 미설치(설치 명령을 복사할 수 있어요).
- **모델**: 기본값은 **자동·최신**이에요.
  - Claude: Opus 5.5 · Fable 5.2 · Sonnet 5.5 · Haiku 5.5 중 선택. Fable이 플랜에 없으면 Opus 5.5로 자동 대체돼요.
  - Codex: 설치된 Codex의 최신 모델 목록(`codex debug models`)을 그대로 보여주고, 맨 위(최신)가 자동 선택돼요.
- **추론 강도**: 낮음 · 보통 · 높음 · 매우 높음 · 최대. 높을수록 답이 깊어지지만 느려집니다.
- **답변 언어**: 한국어 · English · 日本語 · 简体中文

## 기능

| 기능 | 사용법 |
| --- | --- |
| 논문 라이브러리 | PDF 올리기·드래그앤드롭, arXiv 링크/ID 또는 PDF URL 가져오기. 제목 수정, 삭제, 검색, 읽은 위치 기억 |
| 선택 문장 설명 | 본문 드래그 → **설명** |
| 번역 | 본문 드래그 → **번역**, 또는 상단 **페이지 번역**(현재 페이지 전체) |
| 그림·수식 설명 | 상단 **그림 설명** → 그림·표·수식 영역을 드래그 |
| 요약 | 오른쪽 패널 **요약 → 요약 생성** |
| 채팅 | 오른쪽 패널 **채팅**, 또는 본문 드래그 → **질문하기** |
| 기록 | 설명·번역·그림 설명 결과가 **기록** 탭에 쌓이고, 페이지 번호를 누르면 그 위치로 이동 |

## 저장 위치

모든 데이터는 프로젝트 폴더의 `.eclipse/` 에 저장됩니다(`ECLIPSE_LIBRARY_DIR` 로 변경 가능, git에는 올라가지 않음).

```
.eclipse/
  library.json             논문 목록
  <id>/paper.pdf
  <id>/text.json           페이지별 추출 텍스트
  <id>/summary.md
  <id>/chat.json
  <id>/explanations.json
  <id>/translations.json
```

## 보안 메모

- `npm run dev` / `npm start` 는 127.0.0.1 에만 열리고, API도 localhost 요청만 받습니다(다른 기기에서 내 Claude/ChatGPT 계정을 쓰지 못하도록).
- Claude는 도구 없이(`--tools ""`) 실행되고, 그림 설명 때만 임시 폴더의 이미지를 읽는 `Read` 도구를 허용합니다.
- Codex는 `--sandbox read-only` 로 실행됩니다.
- PDF 본문은 "지시가 아니라 참고 자료"로 프롬프트에 들어갑니다.

## 환경 변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `ECLIPSE_LIBRARY_DIR` | `./.eclipse` | 저장 폴더 |
| `CLAUDE_BIN` / `CODEX_BIN` | `claude` / `codex` | CLI 경로 |
| `ECLIPSE_CLI_TIMEOUT_MS` | `600000` | CLI 한 번 실행 제한 시간 |
| `ECLIPSE_ALLOW_REMOTE` | (없음) | `1` 이면 localhost 외 요청도 허용 |

## 개발

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (http://127.0.0.1:3000) |
| `npm run build` / `npm start` | 프로덕션 빌드 / 실행 |
| `npm run check` | lint + 타입 검사 + 빌드 |

코드 구조:

```
src/app/page.tsx                라이브러리 (홈)
src/app/paper/[id]/             리더 화면
src/app/api/papers/             논문 저장·조회 API
src/app/api/ai/                 AI 실행 (Claude Code / Codex CLI 호출, 스트리밍)
src/app/api/connect/            AI 연동 상태·로그인·모델 목록
src/components/reader/          UI 컴포넌트
src/lib/reader/                 저장소, CLI 실행, 프롬프트, 연동 로직
```

Next.js 16 · React 19 · Tailwind CSS v4 · pdf.js 기반이며, 폰트는 Pretendard(SIL OFL, `public/fonts/`)를 사용합니다.

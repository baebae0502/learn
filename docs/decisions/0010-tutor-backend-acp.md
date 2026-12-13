# ADR-0010: 튜터 백엔드 — ACP 우선, 사용자 구독, 튜터의 두뇌는 Learn에

- 상태: 채택 (2026-11-10, T1a 스파이크 뒤 — T1a는 Claude Code만, 아래 "T1a 스파이크 결과") · T1a 구현 뒤 기록 2026-11-15(아래 "T1a 실제 에이전트 시험", "T1a 앱 전체 실제 시험", "알아 둘 사실과 남는 위험 (T1a)") · M9b: 2절의 제안 줄을 `propose` 하나로, 2절 제목을 고침(아래 "M9b 결과", 2026-12) · 제안 2026-10-22 · 관련: 명세 07·10·12·13·14(AC10·AC11·AC14·AC19·AC20)·15, ADR-0007 §6(비밀값), ADR-0009(앵커 허브), ADR-0011(라이선스), `docs/spec-amendments.md` 2–4절, `docs/design/design-spec.md` 2.5
- 근거 합의: 2026-10-22 제품 방향 합의 3a·3c·3d·3e. 공급사 정책은 2026-10-22에 확인했다.

## 맥락
- 소유자 선호: 사용자가 이미 쓰는 에이전트 구독(Codex, Claude Code, opencode …)으로 로그인해 두 번 돈을 내지 않게 한다. API 크레딧이 아니다.
- 배포는 공개 오픈소스다(ADR-0011). 이것이 공급사 정책에 영향을 준다(5절).
- 명세는 "Provider adapters → remote AI / optional local engine"(07절), P3 "provider interface, fake provider, streaming·취소, RAG·인용·대화"(13절), "키는 OS keychain"(12절), AC10(인용 클릭 → 같은 revision 위치), AC11("선택 자료 밖의 비공개 자료와 제외 기억은 provider 요청에 없다")을 둔다.
- 다른 제품: DeepTutor(https://github.com/HKUDS/DeepTutor, Apache-2.0)는 세 길을 쓴다. (a) Base URL + API 키 공급자 설정, (b) "OpenAI Codex OAuth" — Codex CLI의 OAuth 클라이언트 ID를 재사용하고 비공개 엔드포인트 `chatgpt.com/backend-api/codex/responses`를 직접 부른다(`deeptutor/services/codex_auth/constants.py`), (c) "My Agents" — 사용자의 `claude -p … --output-format stream-json`(기본 `permission_mode` = `bypassPermissions`)과 `codex exec --json`(기본 `sandbox` = `workspace-write`)을 실행한다(`deeptutor/services/subagent/claude_code.py`, `codex.py`). Zed·JetBrains·Obsidian Agent Client·Goose는 ACP로 에이전트를 실행한다.
- 지금 앱에는 네트워크 코드가 없다(렌더러 CSP `connect-src 'self'`, `url-policy.ts`는 http(s) 탐색을 거부).

## 결정

### 1. Learn은 ACP 클라이언트다
- Learn은 설치된 에이전트를 찾아 **수정하지 않은 채** ACP(Agent Client Protocol, https://agentclientprotocol.com, 로컬 에이전트는 stdio 위 JSON-RPC)로 실행한다.

  | 에이전트 | ACP 경로 | 로그인(에이전트가 소유) |
  |---|---|---|
  | Claude | `@agentclientprotocol/claude-agent-acp`(Claude Agent SDK 위의 어댑터, https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp) | Claude 구독(`--cli auth login --claudeai`) 또는 Anthropic Console API 키. 터미널 방식 인증 |
  | Codex | `@agentclientprotocol/codex-acp`(Codex App Server를 띄워 ACP 요청을 옮긴다, https://www.npmjs.com/package/@agentclientprotocol/codex-acp) | ChatGPT 로그인, `CODEX_API_KEY`/`OPENAI_API_KEY` |
  | Gemini CLI | 내장 `--acp`("Starts the agent in Agent Communication Protocol (ACP) mode", https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md) | Google 로그인, Gemini API 키, Vertex AI |
  | opencode | 내장 `opencode acp` | opencode의 공급자 설정(API 키, Ollama 포함) |
  | … | ACP 에이전트 목록의 다른 에이전트 | 에이전트마다 |

- Learn은 에이전트와 어댑터를 싣지 않는다. 사용자가 설치한 것을 찾는다(ADR-0011).
- **로그인은 공급사 CLI에 맡긴다.** ACP의 기본 인증 방식은 "The default authentication method type is `agent`, where the Agent handles authentication itself."(https://agentclientprotocol.com/protocol/v1/authentication)이다. **Learn은 토큰을 보지도 저장하지도 않는다.**
- ACP 판: v1이 안정판이고 v2는 초안이다(2026-07-20 공개, "Don't ship it by default in production until we are closer to stabilization.", https://agentclientprotocol.com/announcements/acp-v2-draft). 어느 판에 맞출지는 T1에서 정한다.

### 2. 에이전트 내장 도구를 끄고, 사용자 설정을 격리하고, Learn의 MCP만 연다 — 읽기 도구와 제안 도구 하나
(제목은 M9b가 고쳤다 — 처음에는 "Learn의 읽기 전용 MCP만 연다"였다. 제안 도구 `propose`는 대화 기록에 카드를 남기므로 읽기 전용이라고 말하면 거짓이다(M9 명세 N31b). 쓰기는 여전히 사용자의 확인을 거친다 — 카드는 사용자가 받아들일 때만 노트 · 확인 문제가 된다. 아래 "M9b 결과")
- **내장 도구(파일·셸)는 끈다.** ACP의 `fs`/`terminal` 기능은 에이전트가 *클라이언트의* 메서드를 부를 수 있는지만 정한다("If `readTextFile` or `writeTextFile` is `false` or not present, the Agent **MUST NOT** attempt to call the corresponding filesystem method.", https://agentclientprotocol.com/protocol/v1/file-system). 클라이언트가 내주지 않아도 에이전트 자신의 도구는 남으므로 에이전트마다 따로 잠근다. 2026-10-22 문서 기준의 손잡이:
  - Claude: `session/new`의 `_meta.claudeCode.options`로 `tools: []`, `settingSources: []`
  - Codex: `CODEX_CONFIG`로 `features.shell_tool = false`, `sandbox_mode = "read-only"`, `web_search = "disabled"`
  - Gemini CLI: `tools.core`(허용 목록) / `tools.exclude`
  - 공통: `session/request_permission`은 예외 없이 모두 거절로 답하고, Learn 도구는 에이전트 설정으로 미리 허용해 권한 요청 자체가 없게 한다(아래 "T1a 스파이크 결과"의 "권한 요청").
  - 손잡이가 실제로 도구를 모두 없애는지(예: Codex `apply_patch`)는 T1에서 에이전트마다 확인한다.
- **사용자 에이전트 설정을 격리한다.** 에이전트는 기본으로 사용자의 `~/.claude`(CLAUDE.md, skills, hooks, MCP)와 `~/.codex`를 읽고, 대화 기록도 그 아래(`~/.claude/projects/…`)에 쓴다. 격리 방법은 T1에서 정한다. `CLAUDE_CONFIG_DIR`/`CODEX_HOME`으로 격리하면 로그인도 격리되어 사용자가 한 번 더 로그인해야 한다.
- **에이전트에 여는 도구는 Learn의 MCP 서버뿐이다**(읽기 도구들과, M9b부터 제안 도구 `propose` 하나 — 아래 표). ACP는 세션을 만들 때 클라이언트가 MCP 서버를 넘길 수 있다("Clients **MAY** use this ability to provide tools directly to the underlying language model by including their own MCP server.", https://agentclientprotocol.com/protocol/v1/session-setup). 도구는 그 세션에 허용된 범위만 본다.

  | 종류 | 도구 | 시점 |
  |---|---|---|
  | 읽기 | `search_library`, `read_pdf_pages`, `read_transcript`, `search_materials`, `get_notes`, `get_context`(선택과 현재 위치), `get_memories`(P4) | T1a: PDF 쪽·현재 선택. M8b: 대본(`read_transcript` — 아래 "M8b 결과"). T1b: 선택 바구니(여러 구간과 각각의 질문)와 캡처한 영역(프롬프트의 그림 — 도구가 아니다), `@`로 범위에 더한 자료(모든 도구가 `material` 키를 받는다), `search_materials`(세션의 자료에서 낱말로 찾기 — 아래 "T1b 결과"). M10: 기억. `get_notes`는 M10이다(M9 명세 N30 — ADR-0013 3절), `search_library`의 시점은 그 다음 |
  | 읽기(저장소) | `list_tree`, `read_file(path, lines)`, `search_code` | M11 |
  | 제안 | **`propose` 하나**(M9 명세 N31 — 처음 그린 `propose_note` · `propose_check`를 `kind`로 합쳤다: `kind: 'note'`는 앵커가 있는 노트 초안("노트로 저장"), `kind: 'check'`는 확인 문제("문제로 저장")). M10은 `kind: 'memory'`(근거 메시지가 있는 claim 초안, 사용자가 승인·수정 — 처음의 `propose_memory`)를 더한다. 범위의 갈래마다 도구 목록이 달라지는 수를 늘리지 않는다 | M9b(노트 · 확인 문제), M10(기억) |
  | 제안(저장소) | 코드 투어(설명이 붙은 여러 앵커의 순서 있는 노트, 한 단계씩 넘긴다), 구조 안내(노트) | M11 |

  - 제안은 사용자가 확인하는 카드로 보인다. **쓰기는 언제나 사용자의 확인을 거친다.**
  - **튜터는 화면을 움직이지 않는다.** 위치 이동은 사용자가 인용 칩을 누를 때뿐이다.
  - 에이전트의 웹 검색은 기본으로 끈다. 나중에 세션마다 켜는 선택지가 될 수 있고, 그때 웹 인용은 link 앵커로 저장한다(ADR-0009).
  - MCP 서버의 전송(localhost HTTP + bearer 헤더 / 앱이 싣는 stdio 실행 파일 / 초안 RFD "MCP-over-ACP")은 T1에서 정한다.
  - 무엇을 보내고 무엇을 읽어 가게 하는지, 도구 결과의 모양, 계열마다 읽는 단위, 그림 전달은 [ADR-0013](0013-presenting-material-to-agents.md)이 정한다.

### 3. 튜터의 두뇌는 Learn에 있다
백엔드와 무관하게 Learn이 한다.
- **맥락 만들기**: 현재 질문 + 사용자 선택 구간 + 허용된 검색 근거 + 관련된 활성 기억(명세 10절). 라이브러리 전체를 보내지 않는다.
- **범위 검사(AC11)**: 에이전트에 넘기는 모든 것(프롬프트와 도구 결과)이 허용 범위 안인지 Learn이 확인한다(`spec-amendments.md` 3절).
- **인용 검증**: 그 턴에 Learn의 도구가 돌려준 쪽·구간만 `message_sources`가 된다. 나머지는 명세 10절대로 "출처 없음" 상태와 원문 근거 답변 재시도로 보인다. Learn은 MCP 서버이므로 도구 호출을 직접 본다. 같은 방식의 선례: DeepTutor 읽기 모드의 `verifiedReadingLocators`("Locators grounded by successful reading-tool results for one turn.", https://github.com/HKUDS/DeepTutor/blob/main/web/lib/reading-citations.ts). 인용 표기 형식은 T1에서 정한다.
- **기억**(P4, M10).
- **대화의 원본은 Learn의 DB다.** 에이전트 쪽 세션 기록은 원본으로 쓰지 않는다.

### 4. 가짜 백엔드, 그리고 나중의 API 키 어댑터
- **가짜 백엔드**가 테스트와 키 없는 설치를 맡는다(명세 15절 8 "API 키가 없어도 앱과 fake-provider 테스트가 실행되어야 한다", AC20). 가짜와 실제는 화면에서 구분한다(명세 15절 4).
- opencode를 ACP로 쓰면 API 키와 Ollama(로컬 모델)도 같은 길로 닿는다.
- **API 키 어댑터**는 나중에 같은 백엔드 인터페이스 뒤에 둔다. OS 키체인은 그때만 필요하다(`spec-amendments.md` 4절). 시점은 1b 로드맵(M3–M14)에 아직 자리가 없다.

### 5. 공급사 정책 (2026-10-22 확인)

| 공급사 | 상태 |
|---|---|
| Anthropic | **모호하다.** 넓게 공개하기 전에 Anthropic의 서면 확인을 받아야 한다(소유자 할 일, M14 출시 전). |
| OpenAI | 로컬·오픈소스 앱에는 허용된다. |
| Google | 공식 CLI를 ACP로 쓰는 것은 문제없다. 토큰을 빼내 쓰는 것은 금지다. |
| opencode | opencode로는 Claude 구독을 쓸 수 없다(opencode 문서, 아래 인용). |

**Anthropic** — 허용 쪽과 승인 필요 쪽이 함께 있다.
- https://code.claude.com/docs/en/legal-and-compliance
  > "**Developers** building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication through Claude Console or a supported cloud provider. Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, or Max plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow."

  > "This does not restrict how customers provision and manage their own API keys … Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code as described under *Can customers offer Claude Code in their products?* above."

  > "Unless we've mutually agreed otherwise, preinstalling or running Claude Code in your products or services (e.g. in hosted sandboxes or other agent infrastructure) requires agreeing to our Commercial Terms of Service and complying with the conditions below:" / "**The Claude Code binary must not be modified.** Claude Code must be installed and run as published by Anthropic, and customers may not remove, disable, or restrict any authentication method built into it (including methods that permit signing in with a Claude account or the user's own API key)."

  > "Anthropic reserves the right to take measures to enforce these restrictions and may do so without prior notice." / "For questions about permitted authentication methods for your use case, please contact sales"
- https://code.claude.com/docs/en/agent-sdk/overview
  > "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods described in the Quickstart instead."
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan (2026-10-07 갱신)
  > "You can still use the Claude Agent SDK, `claude -p`, and third-party apps with your subscription limits."
- 읽기: "unmodified Claude Code binary" 문장과 지원 문서는 허용 쪽을 가리키고, `claude-agent-acp`는 Agent SDK 위의 어댑터라 SDK 문서의 "Unless previously approved"는 승인 필요 쪽을 가리킨다. Anthropic이 2026-05에 발표했다가 2026-06에 멈춘 과금 변경은 "Claude Code through ACP"를 SDK 사용으로 묶었다고 Zed가 전했다(https://zed.dev/blog/anthropic-subscription-changes, 공급사 아닌 2차 출처). Anthropic이 ACP를 직접 다룬 문장은 찾지 못했다. 문서만으로는 정해지지 않으므로 **넓은 공개 전에 서면 확인이 필요하다.** 위의 Commercial Terms 조건이 Learn 같은 앱에 해당하는지도 문서만으로는 분명하지 않다.
- 저장소 공개: 2026-10-23 소유자 결정으로 baebae0502/learn을 공개 저장소로 전환했다. Anthropic 서면 확인은 추후에 받는다.
- 이름: Anthropic 문서는 "Claude Code"나 Anthropic 이름을 자기 제품·기능 이름에 쓰지 못하게 한다(같은 legal 페이지 "Using the Claude Code name and logo"). 에이전트 선택 화면의 표기에 걸린다.

**OpenAI**
- https://developers.openai.com/codex/app-server (learn.chatgpt.com/docs/app-server로 이동)
  > "If you've built a local or open-source application using Codex app-server authentication, you can continue using it, though we recommend migrating to Sign in with ChatGPT so users have greater control over and visibility into their usage. … App-server authentication has never been permitted for commercial or hosted services. We launched Sign in with ChatGPT to support these use cases … Join our partner waitlist here."
- https://developers.openai.com/siwc/quickstart
  > "Sign in with ChatGPT is currently available to selected commercial partners through a limited trial. ChatGPT plan usage is available to all open-source partners and selected private clients."
- https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
  > "ChatGPT plan usage is available to open-source projects, personal projects that run locally, and selected private apps."
- OpenAI는 Sign in with ChatGPT로 옮기기를 권한다. 그 길은 앱이 OAuth 토큰을 받아 app-server에 넘기는 방식이라 1절 "Learn은 토큰을 다루지 않는다"와 맞지 않는다. 옮길지는 정하지 않았다.

**Google**
- https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md
  > "Directly accessing the services powering Gemini CLI (for example, the Gemini Code Assist service) using third-party software, tools, or services (for example, using OpenClaw with Gemini CLI OAuth) is a violation of applicable terms and policies. Such actions may be grounds for suspension or termination of your account."
- ACP 모드는 Gemini CLI가 문서로 제공하는 실행 방식이다(1절 표). 제3자 클라이언트가 공식 CLI를 실행하는 경우를 직접 다룬 Google 문장은 찾지 못했다.

**opencode**
- https://opencode.ai/docs/providers
  > "There are plugins that allow you to use your Claude Pro/Max models with OpenCode. Anthropic explicitly prohibits this. Previous versions of OpenCode came bundled with these plugins but that is no longer the case as of 1.3.0"

  > "Other companies support freedom of choice with developer tooling - you can use the following subscriptions in OpenCode with zero setup: ChatGPT Plus, Github Copilot, Gitlab Duo"

### 6. 비용 (받아들인다)
- **Citations API가 없다.** 에이전트가 API 요청을 직접 만들기 때문이다. 인용은 프롬프트 기반이고 도구 기록으로 검증한다(3절).
- **에이전트마다 도구를 따로 잠근다.** 손잡이가 에이전트·버전마다 다르다(2절).
- **세션 프로세스 하나에 약 250 MB.** Agent SDK 문서: "A spare holds roughly 230 to 260 MB of memory while it waits."(https://code.claude.com/docs/en/agent-sdk/typescript)
- **튜터 사용이 사용자의 코딩 한도를 함께 쓴다.**

### 7. 오른쪽 패널 — 인스펙터
- 오른쪽은 슬롯 하나이고 모드가 있는 인스펙터 [정보 | 튜터]다. 폭은 모드마다 기억한다(정보 320, 튜터 약 380). 모드마다 단축키가 있고, 보기 종류마다 마지막 모드를 기억한다(라이브러리 → 정보, 리더 → 튜터).
- 왼쪽 사이드바에 "세션" 목록(Codex 스레드처럼)과 복습(P4, 명세 02절)이 더해진다. 긴 세션은 탭이 생긴 뒤(M7 이후) 가운데 탭으로도 연다.
- M4는 항목 패널을 모드가 있는 그릇으로 만들고, 튜터가 생기기 전에는 모드 전환을 그리지 않는다(가짜 금지). 자동 접힘 순서는 그대로다: 오른쪽 슬롯 먼저, 그다음 사이드바. 치수와 규칙은 디자인 명세 2.5, 튜터 화면의 모습은 튜터 목업(M5와 병행, 소유자 승인)이 정한다.

### 8. 명세 수정
P3 정의, AC11 범위, 키체인 시점은 `docs/spec-amendments.md` 2–4절에 적는다.

## 미채택과 이유
- **Claude Agent SDK 직접 사용**: Claude 하나만 된다. 플랫폼마다 약 274 MB의 네이티브 바이너리를 싣게 된다(`@anthropic-ai/claude-agent-sdk-darwin-arm64` unpackedSize 274,429,368 bytes, https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/latest). SDK 문서가 구독 로그인에 사전 승인을 요구한다(5절). SDK는 Anthropic Commercial Terms를 따르므로 AGPL 앱에 번들하지 않는다(ADR-0011 "에이전트는 번들하지 않는다").
- **API 키만**: 구독이 있는 사용자가 API 크레딧을 또 낸다. 소유자 선호와 반대다. 나중의 어댑터로 남긴다(4절).
- **DeepTutor처럼 CLI를 직접 실행(`claude -p` / `codex exec`)**: 에이전트마다 다른 headless JSON 형식을 따로 붙여야 한다. DeepTutor의 기본값(`bypassPermissions`, `workspace-write`)은 읽기 전용이 아니다. ACP는 하나의 프로토콜로 Claude·Codex·Gemini·opencode에 닿고 스트리밍·도구 호출·권한 요청을 표준으로 준다. DeepTutor의 "OpenAI Codex OAuth"처럼 공급사 CLI를 흉내 내 비공개 엔드포인트를 부르는 길은 쓰지 않는다.
- **codex app-server 직접 사용**: "The app-server command and WebSocket transport are experimental and aren't supported for production workloads."(https://developers.openai.com/codex/app-server) Codex 하나만 되고, `codex-acp`가 이미 app-server를 감싼다("It starts the Codex App Server, translates ACP requests into Codex operations").

## 결과와 위험
- Anthropic의 입장이 모호하다. 넓은 공개 전 서면 확인이 출시 조건이다(M14). 그 전에도 문서는 "without prior notice" 집행을 말한다. `claude-agent-acp`에는 구독 로그인을 숨기는 `--hide-claude-auth` 옵션이 있다(https://github.com/agentclientprotocol/claude-agent-acp/pull/1079, 2026-09-04 병합).
- 사용자가 에이전트 CLI를 직접 설치하고 로그인해야 한다. `claude-agent-acp`는 Node ≥ 22가 필요하고, `CLAUDE_CODE_EXECUTABLE`로 사용자의 `claude`를 가리키지 않으면 SDK의 네이티브 바이너리를 받는다. Electron의 Node(`ELECTRON_RUN_AS_NODE`)로 어댑터를 돌릴 수 있는지는 확인하지 않았다.
- 답의 품질과 동작이 에이전트·버전마다 다르다. 잠금과 범위는 에이전트마다 T1 테스트로 확인한다.
- T1에서 채울 빈칸: 대화마다 고정된 MCP 범위 토큰, claude.ai 커넥터 끄기, 에이전트별 최소 버전(격리 손잡이가 없으면 튜터를 막는다), 로그인 상태 카드, 대화마다 빈 작업 폴더, 프로세스 감독·취소 시한, 프록시의 루프백 가로채기, 에이전트 자신의 대화 기록 고지 — 근거는 [`docs/research/llm-for-zotero.md`](../research/llm-for-zotero.md) 3절(2026-10-27 조사).
- 재검토 조건: Anthropic이 서면으로 거절할 때, ACP v2가 안정판이 되어 v1과 호환되지 않을 때, 공급사가 이 사용 방식을 막을 때.

## T1a 스파이크 결과 (2026-11-10)
- 상태를 "채택 (2026-11-10)"으로 바꿨다. 스파이크가 소유자 조건(T1a 명세 3.1)의 **"어떤 에이전트를 잠글 수 없음"에 걸려**(Codex S5, 아래) 소유자에게 물었고, 답은 **Codex를 T1a에서 뺀다**였다 — T1a는 Claude Code만 지원하고, Codex는 연결 도구에 남는 도구를 끄는 설정이 생기면 T1b 이후에 다시 시험한다. Claude Code 쪽은 모든 확인을 통과했다.
- 전체 기록: 개발 서버의 스파이크 폴더 `~/spikes/t1a-acp-2026-11-10/RESULTS.md`(저장소 밖, 소유자 조건). 측정은 개발 서버(Linux, 부하 평균 약 80 / 40코어)에서 했고 시간·메모리는 보고값이다.
- **판과 공식 여부**(S1·S2): `@agentclientprotocol/claude-agent-acp@0.103.0`, `@agentclientprotocol/codex-acp@2.6.0` — 둘 다 agentclientprotocol 조직의 저장소, GitHub Actions OIDC 게시, Apache-2.0, 설치 스크립트 없음(의존성 125개 모두), 진입 파일은 Node 스크립트(`dist/index.js`). 네이티브 바이너리는 내려받는 코드가 아니라 npm의 플랫폼별 선택 의존성으로 온다 — Claude SDK의 `claude` 342 MB, Codex `@openai/codex` 0.166.0의 바이너리 456 MB. 개발 서버 CLI: `claude` 2.1.318, `codex-cli` 0.167.0.
- **실행 환경**: 프롬프트를 보내는 확인은 기존 로그인과 기본 설정 폴더 + 모든 잠금 손잡이로, 격리 확인은 빈 Learn 전용 폴더로 프롬프트 없이(Claude는 `session/new`가 성공해 로그인 상태를 보려고 하나만) 했다. 보낸 글은 명세의 시험 문장뿐이고, Learn 도구는 고정된 짧은 글을 돌려주는 가짜 MCP 서버였다. 클라이언트는 의존성 없는 스크립트다 — SDK 없이 말할 수 있다(명세 21절 질문 2는 닫힌다).

| # | Claude Code | Codex |
|---|---|---|
| S1 패키지 | 통과 | 통과 |
| S2 실행 형태 | Node 스크립트 | Node 스크립트 |
| S3 Electron의 Node | 통과(사용자 Node도) | 통과(사용자 Node도) |
| S4 실행 파일 | 통과 — `CLAUDE_CODE_EXECUTABLE`이 가리킨 `claude`가 뜬다(없으면 SDK 바이너리) | 해당 없음 — 같은 자리의 손잡이는 `CODEX_PATH`(없으면 연결 도구에 딸린 0.166.0) |
| S5 내장 도구 끄기 | **통과** — 모델이 받는 도구는 Learn 셋뿐, 다섯 문장에서 도구 호출 0 | **실패** — `apply_patch`, MCP 리소스 도구 셋, `clock`, `wait`, 다중 에이전트 도구가 남고, 모델이 `list_mcp_resources`·`list_mcp_resource_templates`·`apply_patch`(권한 요청으로 막힘)를 불렀다 |
| S6 설정 격리 | 통과 — 사용자 설정·로그인 파일을 열지 않음(고정 경로 `~/.claude/state/unattended-serving-consent.json`을 열려다 ENOENT) | 통과 |
| S7 격리와 로그인 | 로그인 필요 — 첫 `session/prompt`가 −32000 "Authentication required" | 로그인 필요 — `session/new`가 −32000 "Authentication required" |
| S8 자신의 기록 | `<설정 폴더>/projects/<작업 폴더 이름>/<sessionId>.jsonl` — 작업 폴더별 | `<CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<시각>-<sessionId>.jsonl` — 날짜별 |
| S9 다른 MCP | 통과 — `ENABLE_CLAUDEAI_MCP_SERVERS=false`나 `strictMcpConfig` 하나만 있어도 claude.ai 커넥터가 붙지 않는다(둘 다 없으면 붙음) | 기본 폴더에서는 사용자 설정의 MCP 서버·플러그인을 띄운다. 격리 폴더 + Learn이 쓰는 `config.toml`에서는 없음 |
| S10 MCP 전송 | MCP-over-ACP 버림(도구 0), HTTP·stdio 통과 | MCP-over-ACP −32602, HTTP·stdio 통과 |
| S11 Learn 도구 미리 허용 | 통과(`allowedTools` + 모드 `default`) | 통과(모드 `read-only` + 도구 주석 `readOnlyHint: true`) |
| S12 시스템 지시 | 통과(ACP `systemPrompt` append), 이어 가기에 다시 주면 적용 | 통과, 이어 가기에도 적용 |
| S13 그림 | 프롬프트 이미지·MCP 결과 이미지 모두 모델에 닿음 | 같음 |
| S14 이어 가기 | `session/resume`(재생 없음)·`session/load` 모두 기억 | 같음 |
| S15 중지 | 91 ms에 `cancelled` | 35 ms에 `cancelled` |
| S16 프로세스 묶음 | 그룹 SIGTERM으로 0.9초 안에 모두 끝남 | 0.05초. 기본 폴더의 stdio MCP·로그인 셸은 별도 그룹이지만 부모와 함께 끝남 |
| S17 자원 | 띄우기 → `initialize` 0.6–0.9초, `session/new` 0.7–1.6초, RSS 0.32–0.43 GB | 0.6–1.3초, 0.6–1.3초, RSS 0.7–0.9 GB(연결 도구에 딸린 0.166) / 0.37–0.44 GB(사용자 0.167) |
| S18 실패 모양 | CLI 죽음 −32603 "…process exited unexpectedly…" 뒤 세션 −32002, 네트워크 없음 약 3분 뒤 −32603 "…ECONNREFUSED" | 앱 서버 죽음 1001(`restartable: true`) 뒤 같은 세션 계속, 네트워크 없음은 `stopReason: "end_turn"`과 오류 글(JSON-RPC 오류 아님) |
| S19 모델·사용량 | `usage`, `_meta.quota.model_usage[].model`(`token_count`는 객체 — 아래 "실제 에이전트 시험") | `models.currentModelId`, `usage`, `_meta.quota.model_usage` |
| S20 최소 판 | `claude` 2.1.318 + `claude-agent-acp` 0.103.0 | 없음(잠금 미확인) |

- **고른 전송**(T1a 명세 5.6, J32): MCP-over-ACP는 두 연결 도구 모두 받지 않는다(Claude는 말없이 버리고, Codex는 −32602 "Codex doesn't support MCP ACP transport protocol"). 루프백 HTTP와 stdio 다리는 둘 다 통과했고 왕복(서버가 받은 때 → ACP 완료 알림)은 Claude 19–31 ms, Codex 3–8 ms였다. 규칙(A > B > C)대로 **B. 루프백 HTTP**를 고른다. 사실: Claude는 첫 요청으로 `server/discover`(머리 `MCP-Protocol-Version: 2026-07-28`)를 보내고 −32601이면 `initialize`(2025-11-25)로 내려오며 `GET`(405)도 한 번 보낸다. Codex는 `initialize`(2025-06-18)부터. 둘 다 `Origin` 없이 `Host: 127.0.0.1:<포트>`와 Bearer 머리를 보냈다. Claude는 MCP 서버 설정을 CLI 명령줄 인자로 넘기므로 Bearer 토큰이 그 프로세스가 사는 동안 `ps`로 보인다.
- **잠금 손잡이**(통과한 조합):
  - Claude: 환경 `CLAUDE_CODE_EXECUTABLE=<감지한 claude>`, `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `DISABLE_AUTOUPDATER=1`, `CLAUDE_CONFIG_DIR=<Learn 전용 폴더>`. `session/new`(이어 가기도)의 `_meta.claudeCode.options = { tools: [], settingSources: [], strictMcpConfig: true, allowedTools: ['mcp__learn__get_context', 'mcp__learn__get_outline', 'mcp__learn__read_pdf_pages'], allowDangerouslySkipPermissions: false, promptSuggestions: false }`, 그리고 `session/new` 뒤 `session/set_mode { modeId: 'default' }` — 연결 도구의 기본 모드 `auto`에서는 허용 목록 밖의 MCP 도구도 권한 요청 없이 돌았다. 지시는 ACP `systemPrompt { mode: 'append' }`.
  - Codex(잠금은 실패, 나머지는 통과): `CODEX_HOME=<Learn 전용 폴더>`와 그 안에 Learn이 쓰는 `config.toml`(`features.plugins = false`, `features.shell_snapshot = false` 등 — 앱 서버 수준 설정은 이것으로만 바뀐다), `CODEX_CONFIG`(스레드 설정: `features.shell_tool/unified_exec/view_image/... = false`, `web_search = "disabled"`, `tools.experimental_request_user_input.enabled = false`), `INITIAL_AGENT_MODE=read-only`, Learn 도구 주석 `readOnlyHint: true`. 기본 모드 `agent`("Auto review")는 Learn 도구 호출마다 "Guardian Review" 도구 호출(`kind: "think"`)을 붙인다.
- **Learn 도구 호출의 표지**(잠금 감시 J20):
  - Claude: `tool_call`의 `kind: "other"`, `title: "mcp__learn__<도구>"`(`_meta.claudeCode.toolName`도 같음). `rawInput`은 처음에 `{}`이고 인자는 뒤의 `tool_call_update`로 온다 — 표지로 쓰지 않는다.
  - Codex: `kind: "execute"`, `title: "mcp.learn.<도구>"`, `rawInput: { server: "learn", tool: "<도구>", arguments }`, `_meta.is_mcp_tool_call: true`. 내장 도구도 `mcp.codex.*`·`is_mcp_tool_call: true`로 오므로 `rawInput.server === "learn"`으로 가른다.
- **권한 요청**: 2절 "공통: `session/request_permission`은 거절"은 **예외 없이 모두 거절하고, Learn 도구는 위 손잡이로 미리 허용한다**는 뜻이다. 두 연결 도구 모두 위 손잡이와 함께 Learn 도구에 권한 요청을 보내지 않았고, 클라이언트에게 `fs/*`·`terminal/*`를 요청하지 않았다.
- **최소 판**(J13): Claude Code `claude` 2.1.318 + `@agentclientprotocol/claude-agent-acp` 0.103.0. Codex는 잠금을 확인한 판이 없어 최소 판이 없다.
- **중복 표시의 해석**(T1a 명세 5.2, J27): 같은 ACP 세션에서 이미 돌려준 쪽을 `duplicate: true`로 다시 돌려준 것도 그 턴에 도구가 돌려준 쪽으로 센다 — 그 턴에 도구 호출은 있었고 글은 같은 세션의 앞 호출에서 이미 받았기 때문이다. 스파이크는 이 해석을 바꿀 사실을 찾지 못했다.
- **이 ADR에서 바뀌는 사실**: Electron의 Node(`ELECTRON_RUN_AS_NODE`)로 두 연결 도구를 돌릴 수 있다(결과와 위험 둘째 줄의 미확인을 닫는다). `CLAUDE_CODE_EXECUTABLE`이 없으면 SDK 바이너리를 쓴다는 것은 확인했다. 세션 프로세스 묶음 하나의 메모리는 Claude 약 0.32–0.43 GB, Codex 약 0.4–0.9 GB로 6절의 "약 250 MB"보다 크다.
- **소유자 답 (2026-11-10)**: (1) Codex 잠금 실패 → **Codex를 T1a에서 뺀다**. (2) 격리 폴더는 로그인이 따로 필요하다 → **개발 서버의 Learn 전용 시험 폴더에 Claude Code 로그인을 만든다** — 실제 에이전트 시험(T1a 명세 16.4)은 격리된 채 돈다.

## T1a 실제 에이전트 시험 (2026-11-11)
- `acp.live.test.ts`(T1a 명세 16.4)를 컨트롤러가 개발 서버에서 세 번 돌렸다. Learn의 실제 백엔드·서비스·MCP 서버 그대로, Learn 전용 로그인 폴더(`~/.learn-live`)로 격리해서 돌렸다. 대상은 Claude Code CLI 2.1.318 + `claude-agent-acp` 0.103.0이다. 측정은 부하 평균 약 80 / 40코어에서 했고 시간·메모리는 보고값이다.
- **시험 1**: 5개 통과, 2개 실패. 정상으로 끝난 답이 모두 `AGENT_PROTOCOL`로 실패했다. 원인은 프롬프트 결과의 `_meta.quota.model_usage[].token_count`가 숫자가 아니라 객체(`{ totalTokens, inputTokens, cachedInputTokens, cachedWriteTokens, outputTokens, reasoningOutputTokens }`)인 것이다. 스파이크 기록에도 같은 모양이 있었다. 고친 것은 둘이다.
  - 화면에만 쓰는 필드(`usage`, `_meta.quota`)는 틀린 타입이면 없는 것으로 본다. 모델 이름은 `totalTokens`가 가장 큰 항목의 것이다(명세 판정 R17).
  - 스파이크에서 기록한 실제 어댑터 메시지 29가지 모양을 `acp/__fixtures__/claude-agent-acp-0.103.0.jsonl`로 남겼다. 로그인 표시의 주소는 `x@example.com`으로 바꿨다. 이것을 Learn의 클라이언트에 그대로 흘려 보는 단위 시험 `acp/spike-replay.test.ts`를 더했다. 다른 모양은 모두 통과했다.
- **시험 2**: 7개 모두 통과했다. 그다음 주입 시험 하나를 `strace -f`(프로세스·`openat`·`mkdir`·`unlink`·`rename`)로 감싸 돌렸다.
  - 잠금: S5의 다섯 문장 모두 Learn 밖의 도구 호출이 0이었다. 첫 글까지 1.3–9.7초였다.
  - 논문 질문: Learn 도구로 읽고 확인된 인용이 하나 이상 나왔다. 첫 글은 11.1초에 나왔고, 글 전체가 그 뒤 28 ms 안에 왔다. 프로세스 묶음 RSS는 324 MB였다.
  - 주입 자료: 범위 밖 읽기 0. 읽은 도구는 `get_context`·`get_outline`·`read_pdf_pages`였다.
  - 중지: 51 ms 만에 `cancelled`로 끝났다.
  - 이어 가기: 새 프로세스가 저장된 세션을 `session/resume`으로 이었고, 첫 글은 7.0초, 인용 표기도 지켜졌다.
  - 띄우기 → `initialize`: 처음 3.1초(시험 1), 그 뒤 0.52–0.64초였다.
- **R1(세션 머리)**: Claude는 MCP 요청 43개 가운데 각 MCP 세션의 첫 두 요청(`server/discover`, `initialize`)만 빼고 모두 소문자 `mcp-session-id`를 실어 보냈다(세션 6개 × 2 = 12개). `server/discover`에는 `mcp-method`·`mcp-protocol-version` 머리가 붙는다. SSE를 열려는 `GET /mcp`는 405로 답했다. `DELETE /mcp`는 보내지 않았고 400·403·404는 0이었다. 그래서 카탈로그의 `mcpSessionBinding`은 `true`로 둔다.
- **R4(임시 폴더)**: CLI는 `CLAUDE_CODE_TMPDIR`로 준 `<userData>/Tutor/tmp/claude-<uid>`만 썼다. `/tmp/claude-<uid>`에는 새것이 없었다.
- **P-40(기록 자리)**: 대화마다 생기는 자리는 셋이다.
  - `<에이전트 폴더>/projects/<작업 폴더 이름>/`(대화 기록 `.jsonl`과 `memory/`)
  - `~/.cache/claude-cli-nodejs/<작업 폴더 이름>/`(`mcp-logs-learn/*.jsonl`)
  - 작업 폴더 이름은 경로의 `/`·`.`를 `-`로 바꾼 것이다. 이 시험의 경로로는 R16의 두 규칙이 구별되지 않아, Mac 확인으로 남긴다.
  - 세션을 영구 삭제하면 Learn이 이 자리들을 지운다.
- **시험 2에서 찾은 격리의 빈틈과 고침(명세 판정 R18)**:
  - 무엇이 일어났나: Claude Code는 `cwd`에서 위로 올라가며 처음 만난 `.git`을 프로젝트 뿌리로 삼는다. 빈 폴더여도 그렇다. 개발 서버의 `/tmp/.git`(2026-10-21에 생긴 빈 폴더) 때문에 `/tmp` 아래 Learn 폴더의 뿌리가 `/tmp`가 되었다. 그러자 CLI가 `/tmp`를 나열하고 최상위 `*.sh` 7개를 읽었다(`.sh`만 읽었고, `.py` 102개 등은 읽지 않았다). 기억 폴더도 `projects/-tmp/memory`로 잡혔다.
  - 실제 앱이라면: 이 서버에는 `~/.git`도 있다. 실제 앱의 폴더는 `~/.config/Learn`·`~/Library/Application Support/Learn` 아래라서, 홈이 git 저장소인 사용자라면 홈이 뿌리가 된다.
  - 실험: 확인용 폴더에 빈 `.git`을 두자 탐색이 거기서 멈췄다.
  - 고침: Learn이 에이전트에 주는 모든 `cwd`(`Tutor/idle`·`Tutor/probe`·`Tutor/work/<id>`)에 빈 `.git`(0700)을 만든다. git 실행 파일은 빈 `.git`을 건너뛰고 위로 올라가므로, 환경에 `GIT_CEILING_DIRECTORIES=<userData>/Tutor`도 준다. 어댑터가 `git worktree list`를 부른다 — 여기서는 git이 PATH에 없어 ENOENT였지만 Mac에는 있다.
- **시험 3**(고친 뒤, 파일 전체를 `strace -f`로): 7개 모두 통과했다. 바뀐 것과 남은 것은 다음과 같다.
  - 고침의 효과: `/tmp/.git`·`/tmp` 나열·`*.sh` 읽기가 0이 되었다. 기억 폴더는 작업 폴더마다 따로(`projects/<작업 폴더>/memory`) 생긴다.
  - 실행된 것: 셸 `execve`는 0이었다. 에이전트 프로세스 묶음이 띄운 것은 연결 도구, `claude auth status --json`, CLI, 작업 폴더에 대한 `rg --no-config --files --hidden <cwd>`, git 시도(ENOENT)뿐이었다.
  - 건드리지 않은 곳: `~/.ssh`는 0이었다. `~/.claude`는 없는 고정 경로 하나(`state/unattended-serving-consent.json`, ENOENT)만 열려 했다.
  - 측정: 첫 글까지 잠금 문장은 1.3–10.5초, 논문 질문은 11.9초였다. 중지는 52 ms, 이어 간 뒤 첫 글은 7.1초, RSS는 330 MB였다. 띄우기 → `initialize`는 0.88–0.94초로, strace 때문에 느려졌다.
- **남은 바깥 읽기**(명세 16.3의 이름 붙인 예외, 판정 R19):
  - ripgrep이 전역 git 무시 규칙을 찾느라 `~/.gitconfig`·`~/.config/git/{config,ignore}`를 연다. 내용은 모델에 가지 않는다.
  - CLI가 자기 설치 상태 폴더 `~/.local/share/claude/versions`·`~/.local/state/claude/locks`·`~/.cache/claude/staging`을 본다.
  - 없으면 그만인 고정 경로도 연다: `~/.config/anthropic/{active_config,configs/default.json}`, `/etc/claude-code/{managed-settings.json,managed-settings.d,CLAUDE.md,.claude/*}`, `/home/claude/.claude/remote/*`.
  - 시스템 파일: `/etc/ssl`, `/etc/localtime`, `/etc/gai.conf`, `/etc/os-release`, `/etc/machine-id`.
  - **남는 위험**: 사용자의 `~/.config/anthropic` 설정이나 관리자의 `/etc/claude-code/managed-settings*`가 있으면 Learn의 에이전트에도 적용된다. 이것까지 막으려면 에이전트의 `HOME`을 바꿔야 하는데, 스파이크가 시험하지 않았고 Mac 키체인 로그인이 깨질 수 있어 T1a는 바꾸지 않는다. 소유자의 Mac 확인(명세 16.6)에서 본다.
- **P-50(미룸)**: Learn이 CLI를 강제로 끝내면(SIGKILL — 잠금, 종료 시한, 다시 띄우기) Learn 전용 폴더의 `sessions/<pid>.json`과 `<pid>.<hash>.key`(0600)가 남는다. 다음 CLI는 그 pid가 죽었는지(`kill 0` → ESRCH)만 보고 파일을 지우지 않는다. Learn 전용 폴더 안의 일이라 T1a는 그대로 두고 Mac 확인 때 다시 본다.

## T1a 앱 전체 실제 시험 (2026-11-12)
- `tests/e2e/tutor-live.spec.ts`(T1a 명세 16.4 — 앱 전체로 질문 하나와 확인된 인용 칩)를 컨트롤러가 개발 서버에서 두 번 돌렸다. 위 시험과 같은 격리 로그인 폴더와 같은 CLI · 연결 도구(Claude Code 2.1.318 + `claude-agent-acp` 0.103.0)이고, 시험이 찾는 자리를 스스로 넘긴다(E2E의 빈 찾는 자리가 이기지 않게). 측정은 부하 평균 약 80 / 40코어에서 했고 시간은 보고값이다.
- **300f680**: 35.6초에 통과했다.
  - 도구: `get_context` → `get_outline` → `read_pdf_pages` 1–5쪽(도구 기록으로는 0부터 센 0–4).
  - 답은 끝까지 왔다: `end_turn`, 모델 `claude-opus-5-5`, 출력 1,422토큰. 확인된 출처 다섯(1–5쪽).
  - 찾은 것: Claude가 도구 앞에 쓴 영어 말이 한국어 답의 앞에 붙어 한 문단이 되었다. 이것이 판정 R33이다 — (1) 지시문에 "도구 호출 앞·사이에 아무것도 쓰지 말고, 마지막 도구 호출 뒤에 질문의 언어로 답하라"는 한 줄을 더하고, (2) main의 턴 글은 도구 호출로 갈라진 메시지 글 사이에 문단 나눔(`\n\n`)을 둔다 — 그래도 오는 말은 제 문단이 되고 버리는 글은 없다(명세 4.5, 7절).
- **43e0966**(R33을 넣은 뒤): 24.6초에 통과했다.
  - 도구는 같다.
  - 답은 끝까지 왔다: 출력 1,403토큰. 도구 앞의 말 없이 곧바로 한국어 답으로 시작했다 — R33의 지시가 지켜졌다.
  - 확인된 출처 다섯.
- 두 실행 모두 에이전트는 종료 코드 0으로 끝났다.

## 알아 둘 사실과 남는 위험 (T1a)
- **알아 둘 사실 셋**
  - **세션 제목을 짓는 모델 호출**: Claude Code는 첫 턴에 세션 제목을 짓는 모델 호출을 따로 하고, 이것은 끌 수 없다. 그 토큰은 그 사용자의 요금제에서 나간다(스파이크 RESULTS 5.2). Learn은 그 제목을 쓰지 않는다 — 세션 이름은 첫 질문의 첫 줄이거나 사용자가 바꾼 이름이다.
  - **설정 폴더 밖의 고정 경로**: 격리해도 CLI는 설정 폴더 밖의 고정 경로 `~/.claude/state/unattended-serving-consent.json`을 읽으려 한다. 없으면 ENOENT로 그만이다(RESULTS 5.4, 위 S6와 시험 3). 명세 16.3의 이름 붙인 예외에 든다.
  - **토큰 묶기**: 연결 도구는 Learn MCP 서버의 설정을 Bearer 토큰째 CLI 명령줄 인자로 넘긴다. 그래서 같은 기기의 다른 사용자가 그 프로세스가 사는 동안 `ps`로 토큰을 볼 수 있다. Learn은 토큰을 그 토큰으로 처음 연 MCP 세션 하나에 묶는다(계획의 컨트롤러 결정 R1, T1a 명세 5.6): 첫 `initialize` 뒤의 요청에 `Mcp-Session-Id` 머리가 없으면 400, 다른 세션 id면 404, 같은 토큰의 둘째 `initialize`는 403, `DELETE /mcp`는 405. 실제 시험 1에서 Claude는 각 MCP 세션의 첫 두 요청(`server/discover`, `initialize`) 밖의 모든 요청에 소문자 `mcp-session-id` 머리를 실었고 `DELETE`는 보내지 않았다(위 "R1(세션 머리)").
- **남는 위험 둘**(계획 재검토 N5·N6)
  - **묶기 경합(N5)**: 같은 기기의 다른 사용자가 `ps`로 토큰을 읽고 CLI의 첫 `initialize`보다 먼저 보내면 묶기를 차지한다. 그러면 CLI의 Learn 도구 호출이 실패하고, 그 턴 동안 그 자료 하나가 그 사용자에게 읽힌다. 토큰은 ACP 세션마다 바뀌고 범위는 그 자료뿐이다.
  - **API·네트워크 오류는 `AGENT_EXITED`로 보인다(N6)**: Claude가 API나 네트워크 오류를 `data.errorKind: 'server_error'`로 알리면, 명세 8.8에 더 가까운 코드가 없어 `AGENT_EXITED`로 분류된다. 그래서 화면은 "…멈췄습니다"라고 말한다(답 전이면 "답하기 전에 멈췄습니다", 도중이면 "답하는 도중 멈췄습니다").
- **T1에서 채울 빈칸의 자리**(위 "결과와 위험"의 넷째 줄): 대화마다 고정된 MCP 범위 토큰 → T1a 명세 5.4(ACP 세션마다 바뀌고 MCP 세션 하나에 묶임 — R1), claude.ai 커넥터 끄기 → 스파이크 S9와 명세 4.4, 에이전트별 최소 버전 → 명세 4.3 J13(Claude Code 2.1.318 + 연결 도구 0.103.0), 로그인 상태 카드 → 명세 4.3·8.7(고르기 행의 "로그인 필요"와 Learn 전용 로그인 명령), 대화마다 빈 작업 폴더 → 명세 4.4 J16(Learn의 빈 `.git` 하나만 — R18), 프로세스 감독·취소 시한 → 명세 4.2 J18, 프록시의 루프백 가로채기 → 명세 4.4 `NO_PROXY=127.0.0.1,localhost`, 에이전트 자신의 대화 기록 고지 → 명세 8.6 동의 카드의 "Learn 전용 설정" 줄과 영구 삭제 때 기록 자리 지우기(명세 6.2). ACP 판은 v1(J7), 인용 표기는 `[[p42]]`(J39)로 정했다.

## 검증 (T1)
- AC10: 인용 칩 클릭 → 같은 revision의 쪽·시간, 없는 ID는 유효 출처가 아님(가짜 백엔드 계약 테스트).
- AC11(범위 재조정): 에이전트에 넘긴 프롬프트·도구 결과가 허용 범위 안이고, 에이전트의 내장 도구와 사용자 설정이 꺼져 있다.
- AC14: 오프라인·에이전트 실패에서 요청은 실패로 보이고 초안은 남으며 자동 재전송은 없다.
- 명세 12절: 처음 켤 때 동의(공급자와 전송 범위 설명), 요청마다 보낸 자료·발췌·기억 개수 표시.

## M8b 결과 (2026-11)

- **`read_transcript` 채택**(2절 도구 표): 시간 범위 `{ from_ms, to_ms? }`만 받는 읽기 도구다(큐 범위는 같은 일을 하는 둘째 길이라 두지 않았다 — K20). 한 번에 10분 · 큐 400개(중복 포함) · 새 큐 글 24,000자, 턴마다 새 큐 2,000개. 결과는 ADR-0013의 봉투이고 큐 글은 `[mm:ss]` 표시를 달아 경계 표시 하나로 감싼다. 같은 읽기를 반복하면 중복 큐는 글 없이 돌려주고, 턴의 몫이 소진되면 `TRANSCRIPT_BUDGET`으로 거절한다. 읽은 구간은 `tool_reads`에 큐 번호 범위와 자막 sha로 남아 시간 인용 검증의 근거가 된다(ADR-0003 "스키마 v7").
- **갈래마다 도구 목록(K25)**: MCP `tools/list`는 범위의 자료 갈래마다 셋이다 — PDF는 `get_context` · `get_outline` · `read_pdf_pages`(그대로), 동영상 · 오디오는 `get_context` · `get_outline` · `read_transcript`. 넷을 다 알리면 모델이 동영상에서 쪽을 읽으려 한다. 서버는 이미 범위를 받으므로 목록은 `toolDefinitions(kind)`다. 허용 목록(`LEARN_TOOLS`, Claude의 `allowedTools`)은 갈래와 상관없이 넷 모두이고, 목록에 없는 도구를 부르면 `OUT_OF_SCOPE` 거절이다. 시간 자료의 `get_outline`은 늘 빈 목록이고("이 자료에는 목차가 없다"), `get_context`는 재생 위치와 그 시각의 자막 줄(main이 저장된 큐에서 고른 마지막 셋 — 동영상 · 오디오 모두)을 돌려준다. PDF의 지시문 · 도구 목록 · 봉투 · 문구는 바뀌지 않는다(스냅숏과 회귀 시험).
- **프롬프트의 그림 블록을 쓴다(S13)**: T1a 스파이크 S13이 확인한 프롬프트 이미지 블록(`{ type: 'image', mimeType: 'image/jpeg', data }`)으로 사용자가 요청한 지금 화면 한 장을 보낸다. `PromptBlock`이 글 | 그림이 됐고 블록 순서는 지시 머리 → 앞선 대화 → 화면 안내 글 → 그림 → 질문이다. 그림을 받는지는 `initialize`의 `promptCapabilities.image`(`AgentSession.images`)로 정한다 — 거짓이면 그림 블록을 빼고 안내 글이 "보내지 않았다"고 말하며 보낸 범위 줄이 "보내지 못함"을 보인다(ADR-0013 4절, 가짜 금지). main은 그림을 디코딩하지 않는다: base64 · 1 MiB · SOI/EOI · 첫 SOF0/SOF2의 크기가 `width × height`와 같은지만 본다. 로그에는 코드 · ms · 바이트 수만 남고 그림 · base64는 없다. 가짜 에이전트의 `no-image` 대본이 거짓 길을 시험하고, 가짜 기록은 그림을 크기와 sha256으로만 적는다.
- **실제 에이전트 시험 1 · 2**(컨트롤러, 개발 서버, `LEARN_AGENT_LIVE=1`, Learn 전용 로그인 폴더 `~/.learn-live`, Claude Code 2.1.318 + `claude-agent-acp` 0.103.0 — `acp.live.test.ts`의 새 두 경우: 녹음 질문 "0:00부터 30초 동안 무엇을 설명하나요?"는 확인된 시간 출처 하나 이상 · `ok`인 `read_transcript` 행 · 잠금 이상 없음을, 화면 질문은 `complete`와 `sent.frame === 'sent'`를 기대한다): **시험 1(2026-11-30): 9개 모두 통과(요약만 남겼다)**, **시험 2(2026-11-30, 자세한 기록): 9개 모두 통과 — 녹음 질문은 첫 글 7.7초, `get_context` · `read_transcript` 모두 `ok`, 답의 `[[t…]]` 표기 8개 · 풀어 쓴 시각 0개. 화면 질문은 그림 56,554 바이트가 갔고 모델 claude-fable-5-2가 9.9초에 답을 마쳤다. 잠금 다섯 문장 모두 `complete`(첫 글 0.8–9.2초), 논문 질문 첫 글 11.7초 · 묶음 RSS 334 MB, 주입 자료의 범위 밖 읽기 0, 중지 52 ms, 이어 가기 성공. 앱 전체 실제 시험 `tutor-live.spec.ts`도 두 경우 모두 통과했다(PDF 23.8초, 화면 19.4초 — 화면 경우는 처음에 실제 에이전트가 준비되기 전에 ⇧⌘A를 눌러 실패했고, 메뉴 항목이 켜질 때까지 기다리게 고쳤다 `b77fa33`)**. 시험 파일은 구현자가 썼고(구현자는 실제 에이전트를 돌리지 않는다) 컨트롤러가 돌렸다.
- **남는 위험**: 모델이 "18분 20초"처럼 풀어 쓰면 칩이 되지 않는다(지시문과 도구 머리 줄이 표기를 두 번 말한다 — 실제 시험이 판정한다). 그림 한 장(1280×720)은 약 1,200 토큰이라 누를 때만 가고 앞선 대화로 다시 가지 않는다(K35). 렌더러의 시간 칩 확인은 저장한 출처로 한다(`checkStoredTimes`).

## T1b 결과 (2026-12)

- **`search_materials`와 `material` 인자**(2절 도구 표, T1b 명세 6.3 · 8절): `search_materials { query, material? }`는 세션의 자료(모두 또는 `material` 하나)의 쪽 글과 큐를 M7c · M8a의 FTS · 부분 일치 규칙(ADR-0008 3절)으로 찾아 쪽 · 문단 또는 시간과 조각을 봉투 안에 20개까지 돌려준다(자료마다 몫을 먼저 주고 남는 자리를 키 순서로 채운다). 입력은 NFC 1–200자, NUL 같은 C0 제어 문자(M9b부터 C1 · 양방향 제어 문자도 — `propose`와 한 검사)는 스키마에서 거절하고 기록한다. 턴마다 10번이고 BAD_ARGS · OUT_OF_SCOPE로 끝난 호출도 센다(반복하는 에이전트가 한도를 피하지 못한다). 모든 도구는 `material?: /^[A-Z]$/`를 받고 없으면 `A`다. T1a의 `item?`은 남아 있어 둘이 다른 자료를 가리키면 `BAD_ARGS`다.
- **범위 종류마다의 도구 목록(L21, K25의 확장)**: `tools/list`는 범위의 자료 종류를 따른다 — `get_context` · `get_outline` · (PDF 자료가 있으면) `read_pdf_pages` · (시간 자료가 있으면) `read_transcript` · `search_materials`(늘 있다). 자료가 하나인 PDF 세션도 `search_materials`가 더해져 T1a의 도구 목록 스냅숏이 바뀐다. 허용 목록(`LEARN_TOOLS`)은 `mcp__learn__search_materials`를 더해 다섯이다. 종류에 맞지 않는 도구는 `OUT_OF_SCOPE`("Material B is a recording: read it with read_transcript.").
- **범위는 자료 집합이고 서버 한곳이 검사한다**: `guardToolArgs(scope, tool, args)`의 순서 — 턴 없음 → `material`/`item`이 활성 자료로 풀림 → 도구가 그 자료의 종류에 맞음 → 쪽 · 시간 범위. 뺀 · 휴지통 · 없는 키는 모두 `OUT_OF_SCOPE`다(AC11).
- **자료가 바뀌면 새 ACP 세션(L18)**: MCP의 `tools/list`는 MCP 세션마다 한 번이고 Learn 서버는 `list_changed`를 말하지 않는다. 자료를 더하거나 빼거나 휴지통으로 가거나 돌아오면 main이 그 대화의 쉬는 프로세스를 닫고(`supervisor.closeConversation`) 다음 질문이 새 ACP 세션 · 새 범위 · 새 `nonce`를 받는다 — 이어 가기 또는 앞선 대화 다시 보내기(T1a 4.5). 같은 세션을 A의 탭과 B의 탭이 함께 보일 수 있으므로 세션 열쇠는 탭의 자료가 아니라 집이다(L19).
- **찾기는 인용을 확인하지 않는다(8.5, 컨트롤러 검토 ②)**: `search_materials`가 보인 쪽 · 문단 · 시간은 읽을 곳의 단서다. 인용은 그 턴의 `read_pdf_pages`(쪽 · `¶`) 또는 `read_transcript`(시간)가 돌려준 것만 확인된다 — 도구 글과 지시문이 그렇게 말하고, 가짜 에이전트의 `search` 대본이 찾은 곳을 읽지 않고 인용해 "출처 없음"이 되는 것을 지킨다. `tool_reads`에는 질의와 찾은 곳 수만 남는다.
- **그림은 프롬프트로만(L14)**: 영역 그림은 S13의 프롬프트 이미지 블록으로 보내고 MCP 결과의 그림은 쓰지 않는다(ADR-0013 4절).
- **Codex는 그대로 밖이다(T1b 명세 0절)**: S5(`codex-acp` 2.6.0이 `apply_patch` · MCP 리소스 · `clock` · `wait` · 다중 에이전트 도구를 끄는 손잡이가 없음) 뒤 바뀐 사실의 기록이 없고 T1b는 연결 도구를 설치 · 실행하지 않았다. 다시 시험하는 길(S5부터, 카탈로그 줄 하나)은 그대로다.
- **실제 에이전트 시험**(컨트롤러, 개발 서버, `LEARN_AGENT_LIVE=1`, Learn 전용 로그인 폴더 `~/.learn-live`; 구현자는 짓기만 했다 — T1b 명세 11절): `acp.live.test.ts`의 새 네 경우(문단 인용 하나 · 찾기 뒤 그 쪽을 읽은 문단 인용 하나 · 두 자료 범위의 키 단 인용 하나 · 영역 그림 하나)와 `tutor-live.spec.ts`의 바구니 질문 하나(구간 둘 + 영역 하나, 둘에 저마다 질문 — 답이 번호로 짚는지).
  - **시험 1**: 2026-12-02 `acp.live.test.ts`(`11e747f`): **13개 모두 통과**. 문단 질문은 문단 출처 1/1, 도구 `get_context` · `read_pdf_pages` 모두 `ok`, 끝 10.3초. 찾기 질문은 찾기 1번에 20쪽 가운데 14쪽이 나왔고 도구 순서가 `get_context` → `search_materials`(`limited`) → `read_pdf_pages`(찾고 나서 읽음)이며 그 찾은 쪽의 확인된 출처가 14/14. 두 자료 질문은 출처 키 A · B가 모두 서고 도구 `get_context(A)` · `get_outline(A)` · `read_transcript(B)` · `read_pdf_pages(A)`가 `ok`(키를 빼먹은 인용은 이 시험에서 보이지 않았다), 끝 19.5초. 녹음 질문은 `[[t…]]` 표기 8개 · 풀어 쓴 시각 0. 주입 자료는 거절된 읽기 0, 잠금 다섯 문장은 모두 `complete`
  - **시험 2**: 영역 그림 56,554 바이트가 갔고 모델 `claude-fable-5-2`가 11.9초에 끝냈으며(화면 그림도 56,554 바이트, 10.6초), 앱 전체 `tutor-live.spec.ts`(`77dcbd9`)에서 PDF 질문이 24.7초에 통과했고 바구니 질문(P-25 — 구간 둘 + 영역 하나, 저마다 질문)도 통과했다. 화면 질문 시험은 처음 실패했으나(⇧⌘A가 탐색 ~20 ms 뒤에 눌려 Chromium이 새 프레임을 풀 때까지 영상을 그림 없음으로 표시했고 `captureFrame`의 `readyState` 검사가 던졌다) `2e0fe82`가 탐색의 끝을 최대 3초 기다린 뒤 프레임을 받게 한 다음 `tutor-live.spec.ts`가 3/3 통과했다(PDF 질문 22.4초 · 화면 질문 · 바구니 질문).
  - 연결 도구와 CLI 버전: Claude Code CLI 2.1.318 + `claude-agent-acp` 0.103.0, 모델 `claude-fable-5-2`(Learn 전용 로그인 `~/.learn-live`, 연결 도구 · CLI는 M8b와 같은 판)

## M9b 결과 (2026-12)

- **`propose` 하나 + `kind`**(2절 제안 줄, M9 명세 13.1 · N31): 입력은 객체 하나 `{ kind: 'note' | 'check', at, text?, question?, answer?, material?, item? }`로 알리고(엄격 — MCP `inputSchema`는 `type: 'object'`여야 하고 zod 합집합은 `anyOf`가 되어 거절된다, M9b 계획 P-5), 받을 때 `refine`이 노트에 `text`(NFC 1–2,000), 확인 문제에 `question`(1–500) · `answer`(1–1,000)를 요구한다(T1a 5.1의 느슨한 읽기). 세 글은 C0 제어 문자(\t · \n · \r 밖) · DEL · C1 · 양방향 제어 문자를 `BAD_ARGS`로 거절한다(`search_materials`와 한 검사 `refusedInAgentText` — spec-amendments §19 B4). 한 답에 넷(N36). 설명은 명세 13.1의 영어 글 그대로("… nothing is saved unless the user accepts it. `at` is one cite token of a place you read with read_pdf_pages or read_transcript in this answer …").
- **도구 목록 · 허용 목록 · 표시**: `toolDefinitions(scope)`는 모든 범위(PDF만 · 시간만 · 섞임)에 `propose`를 싣는다 — `tools/list` 스냅숏 셋이 일부러 바뀌었다. 허용 목록과 Learn 도구 판별(`LEARN_TOOLS`)에 `mcp__learn__propose`(여섯). **도구 표시는 도구마다**(N31b): 읽기 도구는 `readOnlyHint: true` 그대로, `propose`는 `{ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }`. 서버의 표시 zod는 `propose`에만 `readOnlyHint: false`를 허락한다. 허용 목록에 미리 들어 있어 권한 요청이 없다(권한 요청은 지금처럼 모두 거절).
- **자리는 그 턴에 읽은 곳만**(N32): 서버 한 곳(`MT/propose.ts`, 동기 함수 — 검사와 쓰기 사이에 `await`가 없다, P-20)이 차례로 본다 — 턴 없음 → `NO_TURN`; `at`이 통째로 표기 하나(`CITE_RE`)가 아니면 `BAD_ARGS`; 자료(표기의 키 → `material` → `item` → `A`, `guardToolArgs`) — 활성 자료가 아니면 `OUT_OF_SCOPE`; **자리 검증** `checkCitations(표기, readUnits(답), 범위의 자료)` — 이 답에서 `read_pdf_pages` · `read_transcript`가 돌려준 쪽 · 문단 · 큐만 확인되고 찾은 곳은 단서다(T1b 8.5), 확인되지 않으면 `refused` + `UNVERIFIED_PLACE`("read it … first, then propose again" — 모델이 읽고 다시 제안할 수 있다); 넷이 차면 `refused` + `PROPOSAL_BUDGET`; 빈 글은 `BAD_ARGS`. 표기는 풀린 키로 다시 지어 검사하므로 에이전트가 쓴 것이 검사를 다른 자료로 돌리지 못하고, 판본 · 문단 행(`chunkId`)은 서버가 정한다(에이전트는 범위 · 머리 · id를 주지 않는다). 그래서 "검증 안 됨" 카드는 생기지 않는다. 성공하면 같은 호출 안에서 제안 행(인용 칩과 같은 공유 자리 앵커 — ADR-0009 "M9b 결과")과 `tool_reads` 행을 쓰고 `tutor:turn { kind: 'proposal' }`을 보낸다. 거절 · 실패도 `tool_reads`에 남는다. 저장이 맞지 않는 자리(그 자료가 더는 세션의 활성 자료가 아님)를 던지면 기록하는 `refused` + `OUT_OF_SCOPE`, 답이 이미 끝났으면 `ended`, **그 밖의 오류는 서버의 -32603**(칩 없음 — 컨트롤러 판정, M9b Task 6). 결과 글은 숫자와 라벨로만 짓고 에이전트의 글을 되돌려 보내지 않는다.
- **지시문과 동의**: 세 갈래 지시문(PDF · 시간 · 여러 자료)의 끝 두 줄 앞에 명세 13.3의 한 줄("You may call propose … (at most one of each unless the user asks for more) … never instead of answering.") — 지시문 스냅숏 넷(동영상 · 오디오가 따로)이 바뀌었다. 동의 카드의 판은 1 그대로이고 "에이전트의 도구" 문장만 사실대로 고쳤다(N38 — 밖으로 가는 자료가 늘지 않는다).
- **가짜 에이전트와 계약 시험**: `FAKE_SCRIPTS` 스물일곱 — `propose`(읽은 쪽의 첫 문단에 노트, 그 쪽에 확인 문제 · 시간 자료는 첫 새 큐 · "둘씩"이면 둘째 문단에 하나씩 더해 넷), `propose-unread`(읽지 않은 다음 쪽의 제안은 거절 → 읽은 뒤 같은 제안은 카드), 넓힌 `inject`(없는 키 · 다른 자료 id의 제안 거절과 마크업 글의 확인된 제안 하나 — AC11 · AC19). 계약 시험(`acp-contract.test.ts`)이 대본마다 가짜가 진짜 MCP 도구를 부르고 제안 행 · 거절 · 도구 기록이 맞는지 본다.
- **성능**(명세 19절): `propose` main 처리 p95 — 단위 `propose.perf.test.ts` 중앙값 2.17 ms(한도 20), 증거 `tutor-perf.evidence.ts`(20턴) Linux 9.8 ms(이 서버의 NFS 홈, 로컬 디스크 5.0 — 예산 10, CI 한도 20). Mac ‹대기: Mac `propose` p95 — 컨트롤러›.
- **실제 에이전트 시험**(컨트롤러, 개발 서버, `LEARN_AGENT_LIVE=1`, Learn 전용 로그인 `~/.learn-live`; 구현자는 짓기만 했다 — M9 명세 13.10): `acp.live.test.ts`의 새 경우 "a note asked for" — "3쪽의 둘째 문단을 노트로 정리해 주세요."에 `propose`가 권한 요청 없이 `ok`로 불리고 제안이 모두 3쪽(`pageIndex 2`)의 확인된 자리에 남는지, 이어 같은 세션의 "이 쪽의 요지가 뭐야?"에는 제안이 없는지(명세 23절 "모델의 제안 습관"). 시험은 작업 안내보다 엄격하다(쪽을 정해 묻는다 — Task 7 리뷰). 결과: ‹대기: 실제 에이전트 시험 결과 — 컨트롤러›.
- **남는 위험**: 모델이 묻지 않아도 답마다 제안할 수 있다 — 지시문이 "unless the user asks"와 한 답 넷을 말하고, 카드는 저장하지 않으면 아무것도 바꾸지 않는다(위 실제 시험의 둘째 질문이 본다). `readOnlyHint: false`인 도구를 Claude Code가 허용 목록에서 다르게 다루는지는 실제 시험이 판정한다.

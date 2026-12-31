# Nghiên cứu 01 — Giao thức `agy.exe` trên Windows (Verified)

> **Ngày kiểm chứng:** 2026-12-30  
> **Phạm vi:** Kiểm chứng trực tiếp binary `agy.exe` trên máy Windows hiện tại cho `AntigravityCliProvider` (`novel-studio`).  
> **Trạng thái:** Hoàn tất các probe cốt lõi; các mục chưa kiểm chứng thực tế được ghi rõ ở [Mục 8](#8-các-điểm-chưa-kiểm-chứng).  
> **An toàn bí mật:** Không ghi nhận, không in ra bất kỳ API key, token hay thông tin xác thực nào.

---

## Tóm tắt phát hiện quan trọng (So với `PLAN.md` / `NOTES.md`)

| Giả định trong `PLAN.md` / `NOTES.md` | Thực tế đã kiểm chứng trên `agy.exe 1.6.4` | Tác động thiết kế |
|---|---|---|
| Cú pháp gọi: `agy.exe -p --output-format stream-json --disable-slash-commands ...` | **SAI.** `-p` / `--print` / `--prompt` là **string flag**, không phải boolean flag. Đặt `-p` trước cờ khác gây **`EXIT=2`**. Đặt `-p` cuối cùng cũng gây **`EXIT=2`**. Truyền `-p=""` gây **`EXIT=1` (`empty prompt`)**. Truyền `-p -` thì coi `"-"` là prompt và **bỏ qua `stdin`**. | **Bỏ hẳn `-p`** khi truyền prompt qua `stdin`: chỉ gọi `agy.exe --output-format stream-json --disable-slash-commands ...` rồi ghi UTF-8 vào `stdin` và đóng stream. |
| `--json-schema <path>` cần file tạm | Đúng và hỗ trợ **cả đường dẫn file lẫn JSON inline string**. Trong `result.result` có thêm trường `structured_output` đã parse sẵn và `json_schema` được echo lại. | Vẫn nên dùng **file tạm** trên Windows (dọn trong `finally`) để tránh giới hạn `argv`/escape. Lỗi schema trả `EXIT=1` chỉ ở `stderr` (không có NDJSON trên `stdout`). |
| `listModels()` cho `agy_cli` | Có subcommand chính thức: `agy.exe models` (xuất `<id>\t<Display Name>`). Trả 23 model trên máy hiện tại trong ~4.8s. | Parse trực tiếp `agy.exe models` (bỏ dòng trạng thái `Fetching available models...`), cache ngắn hạn trong server. |
| Chỉ có lỗi JSON hoặc chỉ stderr | Tùy pha lỗi: lỗi flag/syntax (`EXIT=2`) và lỗi `--json-schema` (`EXIT=1`) **chỉ ghi `stderr`**; lỗi model/effort/empty prompt/input stream (`EXIT=1`) ghi **cả NDJSON `event:"result"` trên `stdout` lẫn `stderr`**. | Parser của `AntigravityCliProvider` phải xử lý cả `stdout` NDJSON `status:"ERROR"` lẫn trường hợp `stdout` rỗng và chỉ có `stderr`. |
| Overhead prompt nhỏ | Probe 1 dòng đơn giản vẫn tiêu thụ `input_tokens: 18603` và nạp 60 tool trong `init.tools` khi chạy ở `cwd=d:\Repo\novel-studio`. | Cần lưu ý quota và cân nhắc test thêm `--settings` hoặc `cwd` cô lập nếu muốn giảm token nền (chưa kiểm chứng). |
| UTF-8 trên Windows | `agy.exe` nhận và trả UTF-8 tốt (cả tiếng Việt có dấu và chữ Hán). **Bẫy:** PowerShell 5.1 có thể tự chèn UTF-8 BOM (`\ufeff`) vào `stdin`, làm hỏng `--input-format stream-json`. | Node.js `child_process.spawn` (`stdin.end(prompt, 'utf8')`) không chèn BOM — an toàn hơn PowerShell 5.1. |

---

## 1. Vị trí binary, phiên bản & `--help`

### Lệnh đã chạy
```bash
which agy; which agy.exe; ls -la "C:\Users\anhem\AppData\Local\agy\bin" 2>&1
"C:\Users\anhem\AppData\Local\agy\bin\agy.exe" --version 2>&1; echo "EXIT=$?"
"C:\Users\anhem\AppData\Local\agy\bin\agy.exe" --help 2>&1; echo "EXIT=$?"
```

### Kết quả thực tế
- **Đường dẫn trong `PATH`:** `C:/Users/anhem/AppData/Local/agy/bin/agy.exe`
- **Tên file thực tế trên đĩa:** `agy.EXE` (`335365632` bytes, cập nhật `Dec 27 21:36`). Trong cùng thư mục còn có 2 bản cũ dạng `agy.exe.<id>.old` và `agy.EXE.<id>.old` (cơ chế auto-update của CLI).
- **Phiên bản:** `1.6.4` (`EXIT=0`, `318 ms`)
- **Output `--help` đầy đủ (`EXIT=0`, `327 ms`):**
```text
Usage of agy.exe:
  --add-dir                       Add a directory to the workspace (repeatable) (default [])
  --agent                         Agent for the current CLI session
  -c                              Short alias for --continue
  --continue                      Continue the most recent conversation
  --conversation                  Resume a previous conversation by ID
  --dangerously-skip-permissions  Auto-approve all tool permission requests without prompting
  --disable-slash-commands        Disable slash command and skill expansion in print mode
  --effort                        Reasoning effort for the current CLI session (none|low|medium|high|xhigh|max)
  --hub                           Serve the Web UI on a local port instead of the terminal UI
  --hub-port                      Port for the web UI in --hub mode; 0 uses 4400 (default 0)
  -i                              Short alias for --prompt-interactive
  --input-format                  Input format for print mode (text, stream-json). stream-json reads one NDJSON message per line from stdin and runs a turn for each; it requires --output-format stream-json (default text)
  --json-schema                   Optional JSON schema string or path to a schema file to enforce structured output (for stream-json, only applicable to the final result)
  --log-file                      Override CLI log file path
  --mode                          Set the agent execution mode for this session (accept-edits, auto, plan)
  --model                         Model for the current CLI session
  --new-project                   Create a new project for this session
  --no-server                     Run with an embedded language server instead of attaching to or starting a shared server
  --output-format                 Output format for print mode (text, json, stream-json) (default text)
  -p                              Short alias for --print
  --print                         Run a single prompt non-interactively and print the response
  --print-timeout                 Optional time limit for print mode; 0 waits until the turn completes (default 0s)
  --project                       Project ID or project name for the current CLI session
  --prompt                        Alias for --print
  --prompt-interactive            Run an initial prompt interactively and continue the session
  -r                              Short alias for --conversation
  --remote-agent                  Run this session's conversations using remote agents; --project then names a remote project by ID or name, otherwise they open in this machine's default remote project
  --remote-control                Create a remote connection for the CLI session on start up
  --resume                        Alias for --conversation
  --sandbox                       Run in a sandbox with terminal restrictions enabled
  --server                        Attach to a running shared CLI server (fail if none is running)
  --settings                      Settings for this session only, never saved: a JSON object of settings.json keys, inline or as a file path

Available subcommands:
  acp             Start the Agent Client Protocol (ACP) stdio server
  agent           List available agents
  agents          List available agents
  agentview       Open the CLI on the Agent View: every conversation, what waits on you
  changelog       Show changelog and release notes
  conversations   Manage saved conversations (list, clean, compact)
  help            Show help for subcommands
  install         Configure environment paths and shell settings
  login           Sign in to your account
  logout          Sign out and clear saved credentials
  mcp             Manage MCP servers (add, remove, list, enable, disable)
  mic-serve       Serve this machine's microphone to a CLI on another host
  models          List available models
  plugin          Manage plugins (install, uninstall, list, enable, disable)
  plugins         Alias for plugin
  remote-control  Connect this machine to web/mobile Remote Control (start, status, stop)
  server          Manage the shared local CLI server (start, status, stop, restart, run)
  update          Update CLI
  usage           Show account quota usage
```

---

## 2. Xác minh các cờ Headless & cờ liên quan

| Cờ / Subcommand | Trạng thái | Ghi chú thực tế |
|---|---|---|
| `-p` / `--print` / `--prompt` | **Cảnh báo lớn** | Là **string flag** nhận prompt trực tiếp (`-p='...'`). **Không dùng** khi truyền prompt qua `stdin`. |
| `--output-format stream-json` | Đã kiểm chứng | Xuất NDJSON từng dòng UTF-8 trên `stdout`. Hỗ trợ `text`, `json`, `stream-json` (mặc định `text`). |
| `--input-format` | Đã kiểm chứng một phần | Mặc định `text` (plain text từ `stdin` khi không dùng `-p`). `stream-json` yêu cầu `--output-format stream-json` và mỗi dòng JSON phải có field `"event"`. |
| `--disable-slash-commands` | Đã kiểm chứng | Tắt mở rộng slash command và skill trong print mode. |
| `--json-schema` | Đã kiểm chứng | Nhận cả đường dẫn file schema lẫn chuỗi JSON inline. |
| `--model` | Đã kiểm chứng (lỗi) | Nhận model ID (ví dụ `gemini-4-hydrogen-low`) hoặc kiểm tra với danh sách từ `agy.exe models`. |
| `--effort` | Đã kiểm chứng | Giá trị hợp lệ: `none`, `low`, `medium`, `high`, `xhigh`, `max`. |
| `--print-timeout` | Đã kiểm chứng (parse) | Dùng Go `time.Duration` (ví dụ `30s`, `45s`, `0s`). Mặc định `0s` (chờ đến khi hoàn tất turn). |
| `--no-server` / `--server` | Có trong `--help` | `--no-server` chạy embedded language server thay vì gắn vào/khởi động shared server. Chưa benchmark song song. |
| `--settings` | Có trong `--help` | Override `settings.json` tạm thời cho riêng session (inline hoặc đường dẫn file), không lưu lại. |
| `--conversation` / `-r` / `--resume` | Có trong `--help` | Resume cuộc hội thoại theo ID (hữu ích nếu cần debug, không cần cho pipeline dịch stateless từng chương). |
| `--agent` | Có trong `--help` | Chọn agent cho session. |
| `--add-dir` | Có trong `--help` | Thêm workspace directory (lặp được). |
| `--system-prompt`, `--cwd`, `--disable-mcp` | **Không tồn tại** | Không có cờ CLI riêng; `cwd` lấy từ working directory của process khi `spawn`. MCP chỉ có subcommand `mcp disable` (hoặc cấu hình qua `--settings`). |

### Bảng kiểm chứng hành vi `-p` với `stdin`

| Cách gọi | `EXIT` | Thời gian | Kết quả thực tế |
|---|---:|---:|---|
| `-p --output-format stream-json --disable-slash-commands` (dạng cũ trong `NOTES.md`) | `2` | `281 ms` | `stderr`: `Error: -p took "--output-format" as its prompt, so the intended prompt was left as an argument and ignored.` |
| `--output-format stream-json --disable-slash-commands --effort low --print-timeout 30s -p` | `2` | `309 ms` | `stderr`: `flag needs an argument: -p` (+ full usage) |
| `--output-format stream-json --disable-slash-commands --effort low --print-timeout 30s -p=` (kèm `stdin`) | `1` | `792 ms` | `stdout` NDJSON `status:"ERROR"`, `error:"Error: empty prompt. Usage: agy --print \"your prompt here\""`; `stderr` lặp lại lỗi |
| `--output-format stream-json --disable-slash-commands --effort low --print-timeout 30s -p -` (kèm `stdin`) | `0` | `10724 ms` | **Bỏ qua `stdin`**, coi `"-"` là prompt và trả lời `"Bạn muốn làm gì trong \`novel-studio\`?..."` |
| `--output-format stream-json --disable-slash-commands --effort low --print-timeout 30s` (**không có `-p`**, kèm `stdin`) | `0` | `9411 ms` | **ĐÚNG.** Đọc trọn UTF-8 từ `stdin`, stream NDJSON và trả đúng `"Xin chào 你好\n"`. |

---

## 3. Probe 1 — UTF-8 (Tiếng Việt + CJK) qua `stdin` → `stream-json`

### Tham số thực thi
Dùng `System.Diagnostics.Process` trong PowerShell 5.1 (chuyển hướng stdin/stdout/stderr, `StandardOutputEncoding` & `StandardErrorEncoding` đặt `UTF-8`, ghi bytes UTF-8 không BOM rồi `Close()` stdin):

- **Executable:** `C:\Users\anhem\AppData\Local\agy\bin\agy.exe`
- **Arguments:** `--output-format stream-json --disable-slash-commands --effort low --print-timeout 30s`
- **Prompt (`stdin` UTF-8):** `Trả lời đúng 1 dòng: Xin chào 你好`
- **Working directory:** `d:\Repo\novel-studio`

### Kết quả thực tế
- **Exit code:** `0`
- **Wall-clock elapsed:** `9411 ms` (trong đó `result.duration_seconds` = `5.6571864`)
- **`stderr`:** rỗng (`""`)
- **NDJSON quan sát được trên `stdout` (giữ nguyên tên khóa và kiểu dữ liệu; `tools` được rút gọn chỉ trong phần hiển thị để dễ đọc? Không — dưới đây giữ nguyên đầy đủ schema `stdout`):**

```json
{"event":"init","conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","init":{"cwd":"d:\\Repo\\novel-studio","tools":["ask_custom_permission","ask_permission","ask_question","browser_click_element","browser_drag_pixel_to_pixel","browser_get_dom","browser_get_network_request","browser_input","browser_list_network_requests","browser_mouse_down","browser_mouse_up","browser_move_mouse","browser_press_key","browser_refresh_page","browser_resize_window","browser_scroll","browser_scroll_dom","browser_select_option","browser_subagent","call_mcp_tool","capture_browser_console_logs","capture_browser_screenshot","click_browser_pixel","command_status","define_subagent","delete_knowledge","execute_browser_javascript","find_by_name","finish","generate_image","grep_search","invoke_subagent","list_browser_pages","list_dir","list_permissions","list_plugin_accounts","list_resources","manage_inbox","manage_subagents","manage_task","multi_replace_file_content","notebook_edit","notebook_execution","open_browser_url","read_browser_page","read_resource","read_url_content","replace_file_content","run_command","run_workflow","schedule","search_marketplace","search_web","sed_file","send_command_input","send_message","view_file","wait","wait_5_seconds","write_to_file"],"permission_mode":"request-review"}}
{"event":"step_update","step_update":{"conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","step_index":0,"state":"DONE","step_type":"user_input"}}
{"event":"step_update","step_update":{"conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"Xin chào "}}
{"event":"step_update","step_update":{"conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"你好"}}
{"event":"step_update","step_update":{"conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"\n","duration_seconds":3.3982255,"usage":{"input_tokens":18603,"output_tokens":52,"thinking_tokens":47,"cache_read_tokens":0,"total_tokens":18655}}}
{"event":"result","result":{"conversation_id":"37f9664e-a7e3-46f8-962d-33ace8c11c2b","status":"SUCCESS","response":"Xin chào 你好\n","duration_seconds":5.6571864,"num_turns":1,"usage":{"input_tokens":18603,"output_tokens":52,"thinking_tokens":47,"cache_read_tokens":0,"total_tokens":18655}}}
```

### Cấu trúc event rút ra cho TypeScript parser
1. `event: "init"`: `conversation_id: string`, `init: { cwd: string, tools: string[], permission_mode: string, json_schema?: object }`.
2. `event: "step_update"`: `step_update: { conversation_id: string, step_index: number, state: "ACTIVE" | "DONE", step_type: "user_input" | "agent_response" | "finish" | ..., text_delta?: string, duration_seconds?: number, usage?: Usage }`.
   - Lưu ý: khi `state === "DONE"` ở `agent_response`, nó **vẫn có thể mang `text_delta`** (trong Probe 1 là `"\n"`, trong Probe 2 là toàn bộ chuỗi JSON) cùng `duration_seconds` và `usage`.
3. `event: "result"`: `result: { conversation_id: string, status: "SUCCESS" | "ERROR", response: string, error?: string, structured_output?: unknown, json_schema?: object, duration_seconds: number, num_turns: number, usage: Usage, finished_reason?: string }`.
4. `Usage`: `{ input_tokens: number, output_tokens: number, thinking_tokens: number, cache_read_tokens: number, total_tokens: number }`.
5. **Startup overhead:** `wall-clock 9.41s - turn 5.66s ≈ 3.75s` khởi động process/attach language server.
6. **Token overhead:** `input_tokens: 18603` cho một câu 1 dòng (do CLI nạp context/rules/tools của workspace).

---

## 4. Probe 2 — `--json-schema` (file tạm, inline JSON, và lỗi)

Tất cả file tạm được tạo trong `%TEMP%\agy-probe-<guid>\` và xóa sạch trong khối PowerShell `try { ... } finally { Remove-Item -LiteralPath $tmpDir -Recurse -Force }` — đã xác nhận `CLEANED_TMP=True`.

- **Schema dùng test:**
```json
{"type":"object","properties":{"greeting":{"type":"string"},"count":{"type":"integer"}},"required":["greeting","count"],"additionalProperties":false}
```
- **Prompt (`stdin` UTF-8 không BOM):** `Trả từ chào tiếng Việt (Xin chào) và số 2 theo schema.`

### 4.1. Probe 2A — `--json-schema <temp-file>`
- **Args:** `--output-format stream-json --disable-slash-commands --effort low --print-timeout 45s --json-schema <temp-dir>\schema.json`
- **Exit code:** `0` | **Wall-clock:** `7821 ms` | **`stderr`:** rỗng
- **NDJSON thực tế trên `stdout`:**
```json
{"event":"init","conversation_id":"925e7ca6-20ab-43f2-9f36-73f75384863c","init":{"cwd":"d:\\Repo\\novel-studio","tools":["ask_custom_permission","ask_permission","ask_question","browser_click_element","browser_drag_pixel_to_pixel","browser_get_dom","browser_get_network_request","browser_input","browser_list_network_requests","browser_mouse_down","browser_mouse_up","browser_move_mouse","browser_press_key","browser_refresh_page","browser_resize_window","browser_scroll","browser_scroll_dom","browser_select_option","browser_subagent","call_mcp_tool","capture_browser_console_logs","capture_browser_screenshot","click_browser_pixel","command_status","define_subagent","delete_knowledge","execute_browser_javascript","find_by_name","finish","generate_image","grep_search","invoke_subagent","list_browser_pages","list_dir","list_permissions","list_plugin_accounts","list_resources","manage_inbox","manage_subagents","manage_task","multi_replace_file_content","notebook_edit","notebook_execution","open_browser_url","read_browser_page","read_resource","read_url_content","replace_file_content","run_command","run_workflow","schedule","search_marketplace","search_web","sed_file","send_command_input","send_message","view_file","wait","wait_5_seconds","write_to_file"],"permission_mode":"request-review","json_schema":{"type":"object","properties":{"greeting":{"type":"string"},"count":{"type":"integer"}},"required":["greeting","count"],"additionalProperties":false}}}
{"event":"step_update","step_update":{"conversation_id":"925e7ca6-20ab-43f2-9f36-73f75384863c","step_index":0,"state":"DONE","step_type":"user_input"}}
{"event":"step_update","step_update":{"conversation_id":"925e7ca6-20ab-43f2-9f36-73f75384863c","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"{\"count\":2,\"greeting\":\"Xin chào\"}\n","duration_seconds":3.2640971,"usage":{"input_tokens":18681,"output_tokens":80,"thinking_tokens":58,"cache_read_tokens":0,"total_tokens":18761}}}
{"event":"step_update","step_update":{"conversation_id":"925e7ca6-20ab-43f2-9f36-73f75384863c","step_index":2,"state":"DONE","step_type":"finish","duration_seconds":0.3068709}}
{"event":"result","result":{"conversation_id":"925e7ca6-20ab-43f2-9f36-73f75384863c","status":"SUCCESS","response":"{\"count\":2,\"greeting\":\"Xin chào\"}\n","duration_seconds":4.4792053,"num_turns":1,"structured_output":{"count":2,"greeting":"Xin chào"},"json_schema":{"type":"object","properties":{"greeting":{"type":"string"},"count":{"type":"integer"}},"required":["greeting","count"],"additionalProperties":false},"usage":{"input_tokens":18681,"output_tokens":80,"thinking_tokens":58,"cache_read_tokens":0,"total_tokens":18761}}}
```

### 4.2. Probe 2B — `--json-schema <inline-json>`
- **Args:** `--output-format stream-json --disable-slash-commands --effort low --print-timeout 45s --json-schema "{\"type\":\"object\",...}"`
- **Exit code:** `0` | **Wall-clock:** `8386 ms` | **`stderr`:** rỗng
- **Hành vi:** Giống hệt Probe 2A: `init.init.json_schema` echo schema, xuất thêm `step_type: "finish"`, và `result.result.structured_output` = `{"count":2,"greeting":"Xin chào"}`.
- **Chi tiết đáng chú ý:**
  - `agy.exe` chấp nhận **cả file path lẫn inline JSON**. Khuyến nghị `novel-studio` **dùng file tạm** (ghi UTF-8 no-BOM vào thư mục temp riêng của app, xóa trong `finally`) để không dính giới hạn `argv` Windows / lỗi escape dấu `"` khi schema phức tạp (như schema `extract` hoặc `qa`).
  - Có `step_type: "finish"` xuất hiện sau `agent_response` — điều này khớp với mô tả `--help`: `(for stream-json, only applicable to the final result)`.
  - `structured_output` là object đã parse sẵn — backend vẫn nên validate lại bằng **Zod** để bảo vệ ranh giới tin cậy (P4/P6).

### 4.3. Probe 2C & 2D — Negative cases cho `--json-schema`
| Trường hợp | `EXIT` | Thời gian | `stdout` | `stderr` |
|---|---:|---:|---|---|
| File chứa JSON hỏng (`{not valid json`) | `1` | `841 ms` | *(rỗng)* | `Error: invalid --json-schema: schema is not valid JSON: invalid character 'n' looking for beginning of object key string` |
| Đường dẫn file không tồn tại | `1` | `279 ms` | *(rỗng)* | `Error: invalid --json-schema: failed to read schema file "<temp>\missing.json": open <temp>\missing.json: The system cannot find the file specified.` |

---

## 5. Subcommand `models`, `server status` & ma trận mã lỗi

### 5.1. `agy.exe models` (`EXIT=0`, `4840 ms`)
Lệnh: `"C:\Users\anhem\AppData\Local\agy\bin\agy.exe" models 2>&1; echo "EXIT=$?"`
*(Lưu ý từ `fastsh`: quá trình chạy có mở rồi đóng 1 background helper.)*
```text
Fetching available models...
gemini-4-neon-high	Gemini Neon (High)
gemini-4-neon-xhigh	Gemini Neon (XHigh)
gemini-4-neon-medium	Gemini Neon (Medium)
gemini-4-neon-low	Gemini Neon (Low)
gemini-4-carbon-medium	Gemini Carbon (Medium)
gemini-4-carbon-high	Gemini Carbon (High)
gemini-4-carbon-low	Gemini Carbon (Low)
gemini-helium-high	Gemini Helium (High)
gemini-helium-xhigh	Gemini Helium (XHigh)
gemini-helium-medium	Gemini Helium (Medium)
gemini-helium-low	Gemini Helium (Low)
gemini-4-hydrogen-high	Gemini Hydrogen (High)
gemini-4-hydrogen-xhigh	Gemini Hydrogen (XHigh)
gemini-4-hydrogen-medium	Gemini Hydrogen (Medium)
gemini-4-hydrogen-low	Gemini Hydrogen (Low)
gemini-pro-orchestrator-neon	Orchestrator (Neon)
gemini-pro-orchestrator	Orchestrator (Carbon)
claude-opus-5-5-low	Claude Opus 5.5 (Low)
claude-opus-5-5-medium	Claude Opus 5.5 (Medium)
claude-opus-5-5-high	Claude Opus 5.5 (High)
claude-sonnet-5-5-low	Claude Sonnet 5.5 (Low)
claude-sonnet-5-5-medium	Claude Sonnet 5.5 (Medium)
claude-sonnet-5-5-high	Claude Sonnet 5.5 (High)
```
Định dạng dễ parse: bỏ dòng đầu không chứa `\t`, tách mỗi dòng còn lại theo ký tự tab (`id\tdisplayName`).

### 5.2. `agy.exe server --help` & `agy.exe server status`
- `agy.exe server status`: `Status: inactive` (`EXIT=0`, `606 ms`).
- Các subcommand quản lý server: `start`, `status`, `stop`, `restart`, `run`.

### 5.3. Ma trận lỗi & exit code đã kiểm chứng

| Case kiểm thử | `EXIT` | Thời gian | `stdout` (NDJSON?) | `stderr` (rút gọn) |
|---|---:|---:|---|---|
| Flag không tồn tại (`--nonexistent-flag-xyz`) | `2` | `712 ms` | Không (rỗng) | `flags provided but not defined: -nonexistent-flag-xyz` + usage |
| `--print-timeout invalid-dur` | `2` | `290 ms` | Không (rỗng) | `invalid value "invalid-dur" for flag -print-timeout: time: invalid duration "invalid-dur"` + usage |
| `--model nonexistent-model-xyz` | `1` | `2824 ms` | Có (`event:"result"`, `status:"ERROR"`, `finished_reason:"error"`) | `error: invalid model selection (--model "nonexistent-model-xyz" --effort ""): model nonexistent-model-xyz is not recognized...` + list model |
| `--effort bogus` | `1` | `2850 ms` | Có (`event:"result"`, `status:"ERROR"`, `finished_reason:"error"`) | `error: invalid model selection (--model "" --effort "bogus"): invalid --effort "bogus" (valid: none, low, medium, high, xhigh, max)` |
| `-p=` (rỗng) | `1` | `792 ms` | Có (`event:"result"`, `status:"ERROR"`, `finished_reason:"error"`) | `error: Error: empty prompt. Usage: agy --print "your prompt here"` |
| `--input-format stream-json` có UTF-8 BOM (PS 5.1) | `1` | `5093 ms` | Có (`init` + `result` `status:"ERROR"`) | `error: failed to decode stream input: invalid character '\ufeff' looking for beginning of value` |
| `--input-format stream-json` không BOM, gửi `{"foo":"bar"}\n` (Node `v26.2.0`) | `1` | `4574 ms` | Có (`init` + `result` `status:"ERROR"`) | `error: stream input message is missing the "event" field` |

---

## 6. Hướng dẫn triển khai `AntigravityCliProvider` trên Windows

### 6.1. Dọn process tree khi cancel / timeout
- Trên Windows, `child.kill()` trong Node.js có thể không chấm dứt tiến trình con do `agy.exe` tạo ra.
- Khi `AbortSignal` kích hoạt hoặc quá timeout:
  1. Gọi `spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })` (tránh lỗi shell interpolation).
  2. Bỏ qua lỗi `taskkill` nếu PID đã thoát tự nhiên (race condition).
  3. Đảm bảo dọn file temp `--json-schema` trong `finally` **sau khi** sự kiện `close` của `child` đã bắn (trên Windows tránh lỗi lock file nếu process vẫn đang đọc).

### 6.2. UTF-8 stdio & tránh BOM
- Trong Node.js `child_process.spawn(binaryPath, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })`:
  - **Không dùng `shell: true`** (tránh lỗi quoting đường dẫn có khoảng trắng và rủi ro command injection).
  - Ghi prompt qua `child.stdin.end(prompt, 'utf8')` — Node.js không chèn BOM `\ufeff`.
  - Bắt buộc decode `stdout` và `stderr` theo UTF-8 bằng `StringDecoder('utf8')` hoặc `setEncoding('utf8')` để **không làm vỡ ký tự multibyte** (tiếng Việt 2–3 bytes, CJK 3 bytes) bị cắt ngang ranh giới `Buffer` chunk!
- **Bẫy nếu test bằng PowerShell 5.1:** `System.Diagnostics.Process` có thể chèn BOM `\ufeff` khi chạm `StandardInput` trước khi đặt `[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)`. Luôn ghi file UTF-8 no-BOM hoặc chạy test qua Node.js.

### 6.3. Line buffering cho NDJSON stream
- Không bao giờ gọi `JSON.parse(chunk)` trực tiếp trong callback `stdout.on('data')`: một event NDJSON có thể bị tách ra nhiều chunk hoặc nhiều event dồn chung 1 chunk.
- Quy trình chuẩn:
  1. Nối decoded UTF-8 string vào `lineBuffer`.
  2. Tách theo `\n` (`let idx; while ((idx = lineBuffer.indexOf('\n')) !== -1)`), `trim()` (bỏ `\r` nếu có) và bỏ dòng rỗng.
  3. `JSON.parse(line)` từng dòng trong `try/catch`; nếu dòng không phải JSON hợp lệ, ghi vào bounded diagnostic buffer (không log prompt/nội dung truyện nhạy cảm) thay vì crash cả stream.
  4. Khi `child` bắn `close`, xử lý nốt phần còn lại trong `lineBuffer` nếu không rỗng.
  5. Kiểm tra kết hợp `exitCode === 0` **và** đã nhận `event === 'result'` với `result.status === 'SUCCESS'`.

### 6.4. Concurrency, Server & Quota
- `agy.exe server status` mặc định `inactive`; khi gọi `agy.exe` (ví dụ `models` hoặc print mode) CLI tự khởi động/dùng helper nền (`wall-clock` chậm hơn `duration_seconds` ~2–4s).
- Giữ mặc định **1–3 luồng đồng thời** khi `provider.kind === 'agy_cli'` như đã chốt trong `NOTES.md`.
- Nếu chạy nhiều luồng, cần lưu ý rủi ro tranh chấp shared server hoặc quota — cân nhắc thêm tùy chọn nâng cao `--no-server` (hoặc tự `agy.exe server start`) sau khi benchmark thực tế.
- **Lưu ý token:** mỗi turn độc lập ở workspace hiện tại tốn ~18.6k `input_tokens` nền. Nên theo dõi `usage` trả về từ `event:"result"` và hiển thị trong `chapter_jobs.token_usage_json`.

---

## 7. Cấu hình lệnh chuẩn đề xuất cho `novel-studio`

```ts
// Không truyền -p khi gửi prompt qua stdin!
const args = [
  '--output-format', 'stream-json',
  '--disable-slash-commands',
  ...(model ? ['--model', model] : []),
  ...(effort ? ['--effort', effort] : []),
  ...(timeout ? ['--print-timeout', timeout] : []),
  ...(schemaFilePath ? ['--json-schema', schemaFilePath] : []),
];
```
Sau đó: `child.stdin.end(promptText, 'utf8')`.

---

## 8. Các điểm chưa kiểm chứng

1. **Hủy tiến trình thật giữa turn (`taskkill /PID <pid> /T /F`):** chưa chạy live abort test khi `agy.exe` đang stream `agent_response` để xác nhận không còn orphan helper process nào sót lại.
2. **Chạy song song 2–3 process `agy.exe` cùng lúc** (mặc định vs `--no-server` vs `agy.exe server start` trước): chưa benchmark độ ổn định, latency và nguy cơ contention.
3. **`--print-timeout` hết giờ giữa chừng:** chưa kích hoạt timeout thật để ghi lại exact `EXIT` code và NDJSON `finished_reason`.
4. **Hành vi khi model không tuân thủ `--json-schema`:** chưa test schema ép lỗi (hoặc schema phức tạp lồng nhau/array lớn cho bước `extract`/`qa`).
5. **Schema đầy đủ của `--input-format stream-json`:** chỉ mới xác nhận cần field `"event"` và không chấp nhận UTF-8 BOM.
6. **Giảm overhead `input_tokens` (~18.6k):** chưa test chạy `agy.exe` với `cwd` là một thư mục trống riêng của app hoặc truyền `--settings` để tắt MCP/tools không cần thiết khi dịch truyện.
7. **Lọc conversation lưu trữ:** mỗi lần chạy `agy.exe` sinh một `conversation_id` mới; chưa kiểm tra xem các turn print mode có tự tích tụ trong `agy.exe conversations list` hay cần cơ chế dọn định kỳ.

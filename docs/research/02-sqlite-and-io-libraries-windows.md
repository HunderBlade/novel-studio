# Research 02 — SQLite Driver, Import/Export Offline & Mã hóa BYOK API Keys trên Windows

- **Mục tiêu:** Chốt dữ liệu so sánh từ nguồn chính thức và kiểm chứng thực tế trên máy đích cho driver SQLite, thư viện Import/Export offline và mã hóa BYOK API keys trên Windows.
- **Ngày khảo sát:** 2026-12-30 (mọi phiên bản npm và kiểm thử CLI dưới đây đo trực tiếp từ registry chính thức và runtime cục bộ).

---

## 1. Môi trường cục bộ đã kiểm chứng

| Thành phần | Giá trị thực tế |
|---|---|
| OS | `Microsoft Windows [Version 10.0.26220.7051]` |
| Node.js | `v26.2.0` (`NODE_MODULE_VERSION: 147`, SQLite tích hợp `3.53.1`) |
| `pnpm` | `10.28.0` |
| `python` | `3.14.7` |
| `%LOCALAPPDATA%` | `C:\Users\anhem\AppData\Local` |

---

## 2. SQLite Driver & Tầng truy cập dữ liệu (Windows Node `v26.2.0`)

### 2.1. Kết quả kiểm chứng trực tiếp `node:sqlite` trên máy

Chạy trực tiếp trên `node v26.2.0` (không cần cờ CLI `--experimental-sqlite`):
- Export khả dụng: `['DatabaseSync', 'StatementSync', 'Session', 'constants', 'backup']` (`'Database' in require('node:sqlite')` trả về `false` ở `v26.2.0`).
- Phiên bản SQLite tích hợp: **`3.53.1`**.
- `PRAGMA compile_options` liên quan: `ENABLE_FTS5`, `ENABLE_FTS3`, `ENABLE_FTS3_PARENTHESIS`, `DEFAULT_WAL_AUTOCHECKPOINT=1000`, `DEFAULT_WAL_SYNCHRONOUS=2`, `THREADSAFE=1`.
- `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, `VACUUM INTO`, và `sqlite.backup()` đều chạy thành công (`FTS5: OK`).
- Theo tài liệu chính thức (`https://nodejs.org/api/sqlite.json`), trạng thái của `node:sqlite` là **`Stability: 1.2 - Release candidate.`** (ra mắt từ `v22.5.0`).

**Phát hiện quan trọng về FTS5 với tiếng Việt (đã đo trên `node v26.2.0` / SQLite `3.53.1`):**

| Truy vấn `MATCH` trên chuỗi `'Đường Lâm Tiếng Việt ă â đ ê ô ơ ư'` | `unicode61 remove_diacritics 1` | `unicode61 remove_diacritics 2` |
|---|---:|---:|
| `'Tieng Viet'` | `0` match | **`1` match** |
| `'Đường'` | `1` match | `1` match |
| `'duong lam'` | **`0` match** | **`0` match** |
| `'a a d e o o u'` | **`0` match** | **`0` match** |

- **Hệ quả:** `remove_diacritics 2` xử lý tốt hơn dấu thanh tiếng Việt dựng sẵn (`ế`, `ệ`), nhưng **chữ `đ`/`Đ` (`U+0111`/`U+0110`) là ký tự gốc riêng, không phải combining diacritic**, nên FTS5 built-in **không** tự fold `đ` -> `d`. Nếu cần tìm không dấu toàn diện (kể cả `duong` -> `đường`), ứng dụng phải chuẩn hóa thêm một cột phụ (thay `[đĐ]` -> `d` và bỏ dấu bằng `normalize('NFD').replace(/\p{M}/gu, '')`) hoặc dùng trigger/index phụ.

### 2.2. So sánh các SQLite drivers

| Tiêu chí | `better-sqlite3` (`13.2.0`) | `node:sqlite` (`DatabaseSync`) | `sql.js` (`1.17.0`) |
|---|---|---|---|
| Giấy phép / Nguồn | MIT — [WiseLibs/better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | Built-in Node.js — [nodejs.org/api/sqlite.html](https://nodejs.org/api/sqlite.html) | MIT — [sql-js/sql.js](https://github.com/sql-js/sql.js) |
| Stability trên Node `v26.2.0` | Ổn định (production lâu năm) | **Stability 1.2 — Release candidate** (vẫn có khả năng đổi API ở minor mới) | Ổn định nhưng kiến trúc WASM in-memory |
| Prebuilt binaries Windows | Từ [`v13.0.0`](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.0.0) chuyển sang **N-API (`node-addon-api`)**, bỏ `prebuild-install`, đóng gói sẵn `prebuilds/**` (exports `./win32-x64`, `./win32-arm64`), `engines.node >= 22`, **không cần `node-gyp`** trên Windows x64/arm64 | **Zero dependency** (tích hợp sẵn trong Node.js) | Pure WASM, không cần compile nhưng phải nạp toàn bộ DB vào RAM |
| WAL mode | Hỗ trợ đầy đủ ([sqlite.org/wal.html](https://sqlite.org/wal.html)) | Hỗ trợ đầy đủ (đã verify thực tế) | Hạn chế: chạy in-memory MEMFS, không có multi-process `-shm` locking thật; lưu file qua `db.export()` (không gọi được khi đang mở write transaction) |
| FTS5 | Có sẵn (`ENABLE_FTS5`) ([sqlite.org/fts5.html](https://sqlite.org/fts5.html)) | Có sẵn trên bản Node `v26.2.0` hiện tại (đã verify); lưu ý các bản build Node phân phối tùy biến khác có thể tắt cờ này | Bản chính thức mặc định **không bật** FTS5 (phải tự build WASM hoặc dùng fork) |
| Hot backup (`VACUUM INTO` / backup API) | Hỗ trợ `VACUUM INTO` ([sqlite.org/lang_vacuum.html](https://sqlite.org/lang_vacuum.html)) và `db.backup()` | Hỗ trợ `VACUUM INTO` và `sqlite.backup()` (đã verify) | Chỉ có `db.export()` ra `Uint8Array` |
| API sync vs Fastify | Đồng bộ (blocking event loop với query cực nặng). Phù hợp app local-first 1 người dùng; có thể tách Worker nếu sau này có FTS/bulk import lớn | Đồng bộ (`DatabaseSync` / `StatementSync`). Cùng trade-off event loop như `better-sqlite3` | Đồng bộ in-memory + I/O flush thủ công |
| Hỗ trợ `drizzle-orm` | **Có trên bản stable** `0.45.4` (`./better-sqlite3`) | **Chưa có** trên `latest` (`0.45.4`) và **không có** trong `exports` của `1.0.0-rc.6`; chỉ có trên nhánh `beta` (`1.0.0-beta.22` có `./node-sqlite`) | Không phù hợp cho kiến trúc server SQLite WAL |

### 2.3. Tầng ORM: `drizzle-orm` vs Raw Typed Repository

- **`drizzle-orm` (`0.45.4`, [orm.drizzle.team](https://orm.drizzle.team/docs/get-started/sqlite-new)):** Type-safe tốt với `better-sqlite3`, nhưng với schema `novel-studio` khoảng 10 bảng (kèm FTS5 virtual table, triggers, `PRAGMA`, `VACUUM INTO`, query động cho Book Bible), `drizzle-orm` vẫn đòi hỏi SQL thuần ở phần FTS5/migrations đặc thù. Nếu chọn `node:sqlite`, không nên khóa dự án vào `drizzle-orm@1.0.0-beta.22` chỉ để lấy adapter `./node-sqlite`.
- **Raw Typed Repository (SQL thuần + `zod` schemas trong `packages/shared`):** Gọn nhẹ, zero ORM magic, toàn quyền dùng `CREATE VIRTUAL TABLE ... USING fts5`, triggers, prepared statements, `WAL`, `VACUUM INTO`, và **tự do đổi** giữa `better-sqlite3` ↔ `node:sqlite` chỉ qua 1 wrapper file mỏng (`db/connection.ts`).

---

## 3. Thư viện Import / Export Offline trên Windows (không dùng Chromium)

### 3.1. TXT — Nhận diện Encoding & BOM

| Thư viện | Phiên bản / License | Vai trò & Đặc điểm |
|---|---|---|
| [`jschardet`](https://github.com/aadsm/jschardet) | `4.1.0` / `0BSD` | Detector thuần JS/TS (viết lại bằng TypeScript từ v4), chạy được cả Node và browser, nhận diện UTF-8/UTF-16/GBK/GB2312/Shift-JIS/EUC-JP/EUC-KR. |
| [`chardet`](https://github.com/runk/node-chardet) | `2.2.3` / `MIT` | Detector Node-oriented dựa trên thuật toán kiểu ICU, nhẹ, có types. |
| [`iconv-lite`](https://github.com/pillarjs/iconv-lite) | `1.1.0` / `MIT` | Decoder/Encoder thuần JS (không native addon). Hỗ trợ đầy đủ `GBK`, `GB18030`, `GB2312`, `Shift_JIS`, `EUC-JP`, `EUC-KR`, `CP936`/`CP932`/`CP949`; tự strip UTF BOM khi decode (hoặc giữ lại bằng `{ stripBOM: false }`) và hỗ trợ `{ addBOM: true }` khi encode. |

**Lưu ý nghiệp vụ truyện raw:**
- Luôn ưu tiên kiểm tra **BOM trước** (`EF BB BF` UTF-8, `FF FE` UTF-16LE, `FE FF` UTF-16BE), sau đó thử `TextDecoder('utf-8', { fatal: true })` (tránh false-positive trên file UTF-8 ngắn/dài). Chỉ fallback sang `jschardet` / `chardet` khi UTF-8 strict lỗi, và cho phép người dùng **chọn đè encoding** ở màn hình Preview nếu file ngắn bị đoán nhầm (ví dụ `GBK` vs `Big5` hoặc `Windows-1252`).

### 3.2. EPUB — Import & Export

| Thư viện | Phiên bản / License | Vai trò & Đánh giá |
|---|---|---|
| [`jszip`](https://github.com/Stuk/jszip) | `3.10.2` / `MIT OR GPL-3.0-or-later` | Đọc/ghi archive `.epub` (ZIP OCF). Cần dùng cho **cả** Import lẫn Export (và tái sử dụng được cho đọc XML DOCX khi cần). |
| [`fast-xml-parser`](https://github.com/NaturalIntelligence/fast-xml-parser) | `5.12.2` / `MIT` | Parse `META-INF/container.xml`, `content.opf` (manifest/spine/metadata), `toc.ncx`, `nav.xhtml` và trích text XHTML an toàn (pure JS, không chạy code). |
| [`epub-gen-memory`](https://github.com/cpiber/epub-gen-memory) | `1.1.2` / `MIT` | Tiện xuất nhanh, template `epub3` có sẵn `xml:lang`/`lang`, `<dc:language>`, `toc.xhtml` (`properties="nav"`) và `toc.ncx`. **Hạn chế:** repo ngừng cập nhật từ `2024-07-29`, kéo **13 dependencies** (gồm `node-fetch` không cần thiết cho offline, `ejs`, `htmlparser2`, `css-select`, `ow`...). |

- **Khuyến nghị:** Dùng **`jszip` + `fast-xml-parser`** cho Import, và **tự viết bộ EPUB 3 builder gọn (~150–200 dòng) trên nền `jszip`** cho Export thay vì cài `epub-gen-memory`. Kiểm soát tuyệt đối: entry đầu tiên `mimetype` không nén (`STORE`), `content.opf` (`version="3.0"`, `<dc:language>vi</dc:language>`), `nav.xhtml` (`epub:type="toc"`), `toc.ncx` (tương thích thiết bị EPUB 2 cũ), và mọi XHTML đều có `xml:lang="vi" lang="vi"` + escape XML chặt chẽ.

### 3.3. DOCX — Import & Export

| Chiều | Thư viện | Phiên bản / License | Đánh giá |
|---|---|---|---|
| Import | [`mammoth`](https://github.com/mwilliamson/mammoth.js) | `1.13.1` / `BSD-2-Clause` | Chuyển `.docx` sang HTML ngữ nghĩa sạch (`<p>`, `<h1>`–`<h6>`), loại bỏ style rườm rà; hỗ trợ TypeScript sẵn. Sau đó tách `<p>`/`<h*>` (bằng `fast-xml-parser` hoặc parser nhẹ) thành đoạn văn. Có thể fallback `jszip` + `fast-xml-parser` đọc trực tiếp `word/document.xml` nếu gặp file lỗi/đặc biệt. |
| Export | [`docx`](https://github.com/dolanmiu/docx) | `9.22.0` / `MIT` | Native TypeScript (`./dist/index.d.ts`), tạo `Paragraph`, `TextRun`, `HeadingLevel`, `TableOfContents` (mục lục tự động; lưu ý người dùng Word cần bấm Update Field nếu không bật `updateFields`), tùy chỉnh font Unicode tiếng Việt (`Noto Serif`, `Times New Roman`, `Be Vietnam Pro`) và xuất `Packer.toBuffer(doc)` ghi atomic ra file `.tmp` -> rename. |

### 3.4. PDF — Import (kiểm tra text layer) & Export (font tiếng Việt offline)

#### Import PDF (không hỗ trợ OCR)

| Thư viện | Phiên bản / License | Runtime Deps | Đánh giá |
|---|---|---|---|
| [`unpdf`](https://github.com/unjs/unpdf) | `3.1.1` / `MIT` | **`0` deps (`deps: []`)** | Wrapper hiện đại trên PDF.js, tích hợp sẵn cho Node/Edge, không đòi worker thread hay `@napi-rs/canvas`. Có exports `.` và `./pdfjs`. |
| [`pdf-parse`](https://github.com/mehmet-kozan/pdf-parse) (fork mới) | `2.4.5` / `Apache-2.0` | `@napi-rs/canvas`, `pdfjs-dist` | Bản `2.x` kéo native binary `@napi-rs/canvas` nặng và rủi ro ABI không cần thiết khi chỉ trích text. |
| [`pdfjs-dist`](https://mozilla.github.io/pdf.js/) | `6.5.438` / `Apache-2.0` | — | Mạnh nhất (trả về tọa độ `transform` từng glyph/dòng để dựng lại đoạn văn chính xác), nhưng cấu hình worker/DOM API trên Node.js rườm rà hơn `unpdf`. |

- **Khuyến nghị Import:** Chọn **`unpdf@3.1.1`** (zero external deps, dùng được luôn `./pdfjs` khi cần truy cập từng text item/tọa độ để ghép đoạn).
- **Heuristic phát hiện PDF scan:** Trích xuất tổng số ký tự non-whitespace và số trang; nếu mật độ trung bình trên mỗi trang rất thấp (ví dụ < 20–30 ký tự/trang trên file có nhiều trang, hoặc tổng ký tự = 0 — ngưỡng cụ thể sẽ chốt ở ticket `07`), trả lỗi nghiệp vụ rõ ràng (gợi ý người dùng OCR trước hoặc dùng TXT/EPUB/DOCX).

#### Export PDF offline (bắt buộc nhúng font Unicode tiếng Việt)

| Thư viện | Phiên bản / License | Cơ chế nhúng font | Đánh giá cho tiểu thuyết tiếng Việt |
|---|---|---|---|
| [`pdfkit`](https://pdfkit.org/) | `0.21.0` / `MIT` | Tích hợp sẵn `fontkit` (subsetting mặc định, nhận `.ttf`/`.otf`/`.woff`) | **Phù hợp nhất.** Pure JS (`@noble/ciphers`, `@noble/hashes`, `fflate`, `fontkit`, `linebreak`, `png-js`), stream trực tiếp ra đĩa (ít tốn RAM với truyện hàng trăm chương), API tự nhiên cho dàn trang sách dài, header/footer/số trang/outline bookmarks. |
| [`pdfmake`](https://github.com/bpampuch/pdfmake) | `0.3.16` / `MIT` | Bắt buộc nạp font qua Virtual File System (`vfs`) / `fonts` map | Khai báo JSON tiện cho hóa đơn/báo cáo bảng biểu; giữ toàn bộ AST/layout trong RAM nên nặng hơn khi xuất truyện 500–1000 chương. |
| [`pdf-lib`](https://pdf-lib.js.org/) + `@pdf-lib/fontkit` | `1.17.1` + `1.1.1` / `MIT` | Phải gọi `pdfDoc.registerFontkit(fontkit)` thủ công | Tốt cho chỉnh sửa PDF có sẵn / điền form; thiếu layout engine dàn đoạn & tự ngắt trang nên tự code nhiều hơn hẳn `pdfkit`. |

**Quy tắc bắt buộc khi render tiếng Việt trong PDF (cả 3 thư viện):**
- **Tuyệt đối không** dùng font chuẩn 14 (Helvetica / Times-Roman / WinAnsi) — sẽ vỡ dấu tiếng Việt.
- **Bắt buộc** gọi **`text.normalize('NFC')`** trước khi truyền vào PDF engine để tránh lỗi chồng dấu từ chuỗi Unicode tổ hợp (NFD).
- **Font khuyến nghị (nhúng local offline trong repo/server assets):**
  - Nội dung truyện: **`Noto Serif`** (SIL OFL 1.1) — đầy đủ glyph Latin Extended & dấu tiếng Việt, dễ đọc dài kỳ.
  - Tiêu đề / UI phụ trợ: **`Be Vietnam Pro`** (SIL OFL 1.1, thiết kế tối ưu dấu thanh và móc `ơ`/`ư` tiếng Việt) hoặc **`Inter`** (SIL OFL 1.1).
  - Cả 3 đều theo [**SIL Open Font License 1.1**](https://openfontlicense.org/) (cho phép nhúng/phân phối kèm phần mềm miễn phí, giữ file `OFL.txt`, không bán riêng file font).

### 3.5. CSV — Book Bible Import/Export (RFC 4180 + Excel Windows)

| Thư viện | Phiên bản / License | RFC 4180 & TypeScript | Xử lý UTF-8 BOM cho Excel Windows |
|---|---|---|---|
| [`csv-parse`](https://csv.js.org/parse/) + [`csv-stringify`](https://csv.js.org/stringify/options/bom/) | `7.0.3` + `6.9.0` / `MIT` | Native TypeScript, hỗ trợ cả `/sync` API lẫn Node Streams | **Tốt nhất:** `csv-parse` tự nhận diện/strip BOM khi đọc; `csv-stringify` có option chính thức **`bom: true`** (từ v5.4.0) tự chèn `\uFEFF` ở đầu file. |
| [`papaparse`](https://github.com/mholt/PapaParse) | `5.7.2` / `MIT` | Phổ biến ở browser (Web Workers), types rời | Tự strip BOM khi đọc, nhưng `Papa.unparse` **không có** option BOM — phải nối tay `'\uFEFF' + csv`. |

---

## 4. Mã hóa BYOK API Keys tách khỏi `.db` trên Windows

Mục tiêu: người dùng copy/backup file `data/novel-studio.db` gửi đi nơi khác **không** bị lộ API key, không bắt người dùng nhớ master password, không đòi C++ build toolchain nặng.

| Phương án | Cơ chế | Latency đọc/khởi động | Zero-config UX & Build | Bảo vệ khi copy `.db` | Đánh giá bảo mật & trade-offs |
|---|---|---|---|---|---|
| **A. `@primno/dpapi`** (`2.0.1`, MIT, [primno/dpapi](https://github.com/primno/dpapi)) | Native N-API addon gọi thẳng Windows DPAPI (`CurrentUser` scope + optional entropy) | Rất nhanh (in-process, không spawn shell) | Đóng gói `prebuildify --napi` cho `win32-x64` & `win32-arm64` qua `node-gyp-build` (đã verify `package.json`). **Lưu ý:** chưa có `os`/`cpu` lock trong metadata; cần test load thật trên Node `v26.2.0` (`ABI 147`) ở Phase 0/1 | **Tốt** nếu lưu blob đã mã hóa ở file riêng trong `%LOCALAPPDATA%\novel-studio\secrets.bin` (hoặc DB chỉ lưu `secret_ref`) | Ràng buộc chặt vào Windows user profile; nếu chuyển máy/cài lại Windows phải nhập lại key (chấp nhận được cho BYOK local-first) |
| **B. DPAPI qua PowerShell** (`ProtectedData`, [MS Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata)) | Spawn `powershell.exe` gọi `[System.Security.Cryptography.ProtectedData]::Protect/Unprotect` | Chậm hơn rõ rệt khi spawn mới (hàng trăm ms/lần) -> chỉ nên giải mã 1 lần khi startup/đổi key và cache trong RAM | Zero npm dep, chạy sẵn trên mọi máy Windows | **Tốt** nếu lưu file riêng ngoài `.db` | Tránh truyền plaintext secret qua CLI args (phải đi qua `stdin`); dùng tốt làm **fallback** nếu native addon lỗi load |
| **C. Node `crypto` `AES-256-GCM` + master keyfile bảo vệ bằng DPAPI** | Sinh ngẫu nhiên 32-byte master key 1 lần, **bọc** master key đó bằng DPAPI (`@primno/dpapi` hoặc fallback PowerShell) lưu tại `%LOCALAPPDATA%\novel-studio\master.key`; mã hóa từng API key bằng `AES-256-GCM` (IV 12 byte ngẫu nhiên + authTag) lưu trong file riêng `secrets.enc.json` (tách khỏi `.db`) | Nhanh (unseal master key **1 lần** khi server boot, decrypt/encrypt AES-256-GCM in-process microseconds) | Không cần master password, atomic write (`.tmp` -> rename) | **Tốt nhất** (tách hẳn 2 lớp: copy `.db` không có cả ciphertext lẫn key; copy `secrets.enc.json` không có `master.key` / DPAPI user profile) | Rõ ràng, có xác thực toàn vẹn (AEAD authTag phát hiện file hỏng/bị sửa), chỉ phụ thuộc DPAPI đúng 1 lần lúc unseal master key |
| **D. Keyfile thuần + Windows ACL (`icacls`, [MS Learn](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/icacls))** | Lưu master key plaintext tại `%LOCALAPPDATA%`, khóa quyền đọc bằng `icacls /inheritance:r /grant:r "$env:USERNAME:F"` | Nhanh nhất | Zero dep | Tốt khi copy `.db` | Yếu hơn DPAPI: nếu malware/user admin khác copy thẳng file hoặc backup `%LOCALAPPDATA%`, key vẫn ở dạng plaintext |

---

## 5. Đề xuất Stack Chốt (Recommended Picks)

| Hạng mục | Lựa chọn khuyến nghị | Phương án dự phòng | Lý do chính |
|---|---|---|---|
| **SQLite driver** | **`better-sqlite3` (`13.2.0`)** + **Raw Typed Repository** | `node:sqlite` (`DatabaseSync`) | `v13` dùng N-API đóng gói sẵn prebuild Windows (không cần `node-gyp`), ổn định hơn `Stability 1.2` RC của `node:sqlite`, đảm bảo `ENABLE_FTS5` nhất quán giữa các bản Node |
| **TXT encoding** | **`jschardet` (`4.1.0`) + `iconv-lite` (`1.1.0`)** | `chardet` (`2.2.3`) | `jschardet` v4 native TS (`0BSD`), `iconv-lite` pure JS xử lý đầy đủ BOM và bảng mã CJK (`GBK`/`GB18030`/`Shift_JIS`/`EUC-KR`) |
| **EPUB Import/Export** | **`jszip` (`3.10.2`) + `fast-xml-parser` (`5.12.2`)** + custom EPUB 3 builder | `epub-gen-memory` (`1.1.2`) | Zero bloat (tránh 13 deps cũ của `epub-gen-memory`), dùng chung cặp thư viện cho cả đọc lẫn ghi chuẩn EPUB 3 (`lang="vi"`, `nav.xhtml` + `toc.ncx`) |
| **DOCX Import/Export** | **`mammoth` (`1.13.1`)** (import) + **`docx` (`9.22.0`)** (export) | `jszip` + `fast-xml-parser` (import fallback) | `mammoth` trả HTML ngữ nghĩa sạch để tách đoạn; `docx` native TS hỗ trợ `TableOfContents` và font tiếng Việt |
| **PDF Import** | **`unpdf` (`3.1.1`)** | `pdfjs-dist` (`6.5.438`) trực tiếp | Zero deps (`deps: []`), tránh `@napi-rs/canvas` nặng của `pdf-parse@2.x`, vẫn truy cập được `./pdfjs` khi cần ghép đoạn theo tọa độ |
| **PDF Export** | **`pdfkit` (`0.21.0`)** + **`Noto Serif`** / **`Be Vietnam Pro`** (OFL 1.1) + `.normalize('NFC')` | `pdfmake` (`0.3.16`) | Stream nhẹ RAM cho truyện dài kỳ, built-in `fontkit` subsetting, không cần Chromium hay internet |
| **CSV (Book Bible)** | **`csv-parse` (`7.0.3`) + `csv-stringify` (`6.9.0`, `bom: true`)** | `papaparse` (`5.7.2`) | Native TS, RFC 4180 chặt chẽ, `bom: true` chính thức để Excel Windows mở tiếng Việt không vỡ font |
| **BYOK Secrets** | **Phương án C: `AES-256-GCM` (`secrets.enc.json` ngoài `.db`) + master key bọc bằng DPAPI** (`@primno/dpapi@2.0.1`, fallback PowerShell `ProtectedData`) | DPAPI PowerShell trực tiếp nếu native addon lỗi load | Tách hoàn toàn khỏi `.db`, AEAD integrity, chỉ gọi DPAPI 1 lần khi boot, zero master-password UX |

---

## 6. Open Trade-offs chuyển sang Tickets `03`, `04`, `07`

- **Cho Ticket `03` (Architecture & Data Model):**
  - Chốt hẳn `better-sqlite3@13.2.0` vs chấp nhận `node:sqlite` (zero dep nhưng `Stability: 1.2` RC và API `DatabaseSync` dự kiến đổi tên sang `Database` ở bản Node tương lai). **Lưu ý:** nên đặt seam mỏng `db/connection.ts` để giữ đường lui không đau đớn.
  - Thiết kế tìm kiếm tiếng Việt không dấu với FTS5: vì `unicode61 remove_diacritics 2` **vẫn không** fold `đ`/`Đ` -> `d`, cần chốt có lưu thêm cột `*_normalized` (chỉ mục tìm kiếm phụ) cho `bible_entries` / `paragraphs` hay không.
  - Xác nhận cơ chế backup nóng: `VACUUM INTO` (tạo 1 file snapshot gọn, đã sạch fragment) vs `backup()` (incremental, giữ nguyên trang); luôn ghi ra file `.tmp` rồi đóng handle mới rename.
  - Quyết định có cần Worker thread riêng cho bulk import / FTS rebuild lớn để tránh block Fastify event loop.

- **Cho Ticket `04` (AI Providers & Secret Security):**
  - Smoke test sớm `@primno/dpapi@2.0.1` trên `node v26.2.0` (`ABI 147`, Windows x64) ở Phase 0/1; chốt contract fallback PowerShell `ProtectedData` qua `stdin` (không qua CLI args).
  - Chốt vị trí lưu `master.key` và `secrets.enc.json` (`%LOCALAPPDATA%\novel-studio\` vs `data/secrets/` đã gitignore) và hành vi UX khi người dùng đổi máy/reset Windows (hiển thị trạng thái `needs_reentry` thay vì crash server).

- **Cho Ticket `07` (Import/Export & Chapter Splitter):**
  - Chốt ngưỡng heuristic phát hiện PDF scan (mật độ ký tự/trang tối thiểu) và cách tách đoạn từ PDF dựa trên tọa độ Y (`./pdfjs` trong `unpdf`) vs newline thô.
  - Chốt bộ font nhúng thực tế (chỉ subset/static weight cần dùng: Regular, Italic, Bold, BoldItalic của `Noto Serif` + Bold của `Be Vietnam Pro`) để kiểm soát kích thước bundle/repo.
  - Chốt cơ chế xử lý encoding ambiguous (ví dụ file TXT `GBK` vs `Big5` quá ngắn) trong màn hình Preview: tự động đề xuất top-N candidates từ `jschardet` và cho người dùng chuyển nóng preview.
  - Kiểm chứng tương thích file EPUB 3 xuất ra (`nav.xhtml` + `toc.ncx` + `lang="vi"`) trên Calibre / Apple Books / Kindle / Moon+ Reader và kiểm chứng thực tế dấu tiếng Việt chồng (`ắ, ệ, ộ, ử, ỡ, đ`) trong PDF xuất từ `pdfkit`.

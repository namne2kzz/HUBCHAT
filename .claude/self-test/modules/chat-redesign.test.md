# Self-Test — chat-redesign (Epoch Hub chat UI redesign)

- **Business doc**: chưa có `.dod.md` riêng cho đợt redesign — case soạn theo spec redesign user cung cấp (P1/P2/P3). Phần nghiệp vụ nền: [`messages.dod.md`](../../business/messages.dod.md), [`channels.dod.md`](../../business/channels.dod.md), [`notifications.dod.md`](../../business/notifications.dod.md), [`calendar.dod.md`](../../business/calendar.dod.md).
- **Quy tắc ghi file này**: [`../RULES.md`](../RULES.md) (mục 3)
- **Môi trường chạy**: UI dev server `http://localhost:4203` (code live, hot-reload). KHÔNG dùng `:4202` (container build cũ). SSO DASHBOARD Docker `:4201`.

## Run Log

| Ngày | Giờ | Kết quả | Bug mới | Ghi chú |
|------|-----|---------|---------|---------|
| 2026-11-24 | 12:00 | Partial | BUG-006, BUG-007, BUG-008, BUG-009 | 13 Pass · 4 Fail · 3 Blocked. Fail: welcome CTA chết, slug gõ từng ký tự, bottom tab bar vẫn dọc, bottom sheet không chạm đáy. Blocked: 2 migration chưa apply + thread panel không có lối vào. |

---

## Test Cases

### chat-redesign-01 — Màu bong bóng tin nhắn của mình (light + dark)

- **Business rule**: Chưa có business doc — test theo spec redesign P1.1: tin của mình là chữ trắng trên nền cam đậm (#B8410C-ish), phải đọc rõ ở **cả** light lẫn dark theme.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở `:4203` → `#general`.
  2. Đo `background-color` + `color` của `.bubble-me` và `.bubble-them`, tính contrast ratio.
  3. Settings → More settings → Appearance → Theme = **Light**. Đo lại.
- **Kết quả mong đợi**: cả 2 theme đạt WCAG AA (>= 4.5:1) cho body text.

### chat-redesign-02 — Bề rộng đọc: message và composer cùng trục

- **Business rule**: Chưa có business doc — spec P1.2: message + composer cap ~820px, canh giữa, và **thẳng hàng với nhau** trên màn rộng.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Resize 1440×900, mở `#general`.
  2. Đo `getBoundingClientRect()` của `.bubble-row` và `.composer` (x, width), cùng padding trong.
- **Kết quả mong đợi**: cùng width 820 **và cùng toạ độ x**; mép nội dung bên trong cũng trùng.

### chat-redesign-03 — Gửi message: "Sending…" rồi settle, không nhân đôi

- **Business rule**: [`messages.dod.md`](../../business/messages.dod.md) — message gửi thành công phải persist đúng 1 bản.
- **Realtime**: Không (case này chỉ kiểm optimistic → settle)
- **Bước thực hiện**:
  1. Gõ 1 message có nghĩa vào `#general`, Enter.
  2. Đếm số `.bubble` chứa đúng nội dung đó.
  3. Reload trang, đếm lại.
- **Kết quả mong đợi**: đúng 1 bản trước và sau reload; POST trả 201; không có bản sao.

### chat-redesign-04 — Composer: thanh format ẩn mặc định, hiện qua "Aa"; Ctrl+B/Ctrl+I

- **Business rule**: Chưa có business doc — spec P1.4.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở `#general`, chụp cấu trúc `.composer` khi chưa bấm gì.
  2. Gõ text → Ctrl+A → Ctrl+B; đọc lại `value`. Lặp với Ctrl+I.
  3. Bấm nút "Aa", chụp lại `.composer`.
- **Kết quả mong đợi**: ban đầu không có B/I/S; Attach(+) và Aa nằm cạnh Send; Ctrl+B cho `**...**`, Ctrl+I cho `*...*`; bấm Aa hiện B/I/S/Link/Code.

### chat-redesign-05 — Upload attachment: phần trăm thật + progress bar + X huỷ

- **Business rule**: [`media.dod.md`](../../business/media.dod.md) — attachment upload qua MinIO.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Bấm Attach, chọn file ~20MB.
  2. Poll `.att-chip-sub` + `.att-chip-bar` / `.att-chip-bar-fill` trong lúc upload (25ms/lần).
  3. Thử file 40MB (vượt cap) để xem validation.
  4. Bấm X trên card.
- **Kết quả mong đợi**: phần trăm tăng thật (không giả lập), `aria-valuenow` + bề rộng fill bám theo; file quá cap bị chặn kèm lý do; X gỡ card và huỷ request đang bay.

### chat-redesign-06 — Channel header: Back chỉ ở phone, tên channel mở Details, bỏ nút "Files"

- **Business rule**: Chưa có business doc — spec P1.6.
- **Realtime**: Không
- **Bước thực hiện**:
  1. 1440px: liệt kê nút trên topbar; đọc `display` của `.topbar-back`.
  2. Bấm vào **tên channel**.
  3. 390px: đọc lại `.topbar-back`.
- **Kết quả mong đợi**: 1440px `.topbar-back` = `display:none`, 390px hiện; tên channel là button mở Details; không còn nút "Files" riêng.

### chat-redesign-07 — Details panel: 4 tab + Settings(owner); Files có Media/Files/Links

- **Business rule**: [`channels.dod.md`](../../business/channels.dod.md) — owner mới thấy Settings.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở Details → liệt kê tablist.
  2. Tab Files → liệt kê segmented control.
  3. Gửi 1 message chứa URL vào channel → mở lại Files → Links.
- **Kết quả mong đợi**: Members / Files / Pinned / About (+ Settings vì đang là owner); Files có Media / Files / Links; Links liệt kê URL lấy từ message (domain + URL đầy đủ).

### chat-redesign-08 — Details DOCK ở >= 1280px, overlay ở dưới, Esc đóng

- **Business rule**: Chưa có business doc — spec P1.8.
- **Realtime**: Không
- **Bước thực hiện**:
  1. 1440px: mở Details, đo `position` của panel + width của `.bubble-list` trước/sau khi mở, kiểm tra có scrim không.
  2. Esc.
  3. 900px: mở lại, đo `position` + width `.bubble-list`.
- **Kết quả mong đợi**: >=1280 panel `static`, chat co lại nhường chỗ (dock), không scrim; <1280 `fixed`, chat **không** co (overlay); Esc đóng ở cả hai.

### chat-redesign-09 — Search: filter chip, ↑/↓ di chuyển, Enter nhảy + flash ~2s

- **Business rule**: Chưa có business doc — spec P2.9.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Bấm kính lúp → liệt kê chip.
  2. Gõ 1 từ khoá có trong lịch sử channel.
  3. ↓ ↓ ↑ → theo dõi `.sr-item-cursor`.
  4. Enter → poll class flash trên message đích, đo thời lượng.
- **Kết quả mong đợi**: chip From / Has file / Last 7 days; ↑/↓ đổi đúng item; Enter nhảy đến **đúng** message đang highlight; flash ~2s rồi tắt.

### chat-redesign-10 — Sidebar: section "Unreads" + badge "@" khi bị mention

- **Business rule**: [`notifications.dod.md`](../../business/notifications.dod.md) — mention sinh notification cho người được nhắc.
- **Realtime**: **Có (2 tab)**
- **Bước thực hiện**:
  1. Tab B (isolated context) đăng nhập user thứ 2, đang ở channel khác.
  2. Tab A gửi `@{user B} ...` vào `#general` (chọn qua mention autocomplete).
  3. Tab B **không reload** → đọc sidebar: section Unreads, `.nav-mention`.
- **Kết quả mong đợi**: Unreads nằm trên cùng khi có gì đó chưa đọc; `@` hiện trên channel có mention; cập nhật realtime không cần reload.

### chat-redesign-11 — Empty state: "Welcome back" + summary card + CTA

- **Business rule**: Chưa có business doc — spec P2.11.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Đăng nhập bằng session mới (isolated context) → chưa chọn channel nào.
  2. Đọc `main`; bấm từng summary card và từng CTA.
- **Kết quả mong đợi**: "Welcome back, {tên}", card tổng hợp mention/unread, mục "Recently visited", 2 nút New message / Create channel — và **các nút phải hoạt động**. Không còn chữ "No channel selected".

### chat-redesign-12 — Right-click message → menu; xoá hiện toast "Message deleted · Undo"

- **Business rule**: [`messages.dod.md`](../../business/messages.dod.md) — xoá message.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Gửi 1 message dùng-một-lần.
  2. Right-click lên bong bóng → liệt kê menu.
  3. Delete message → poll `.toast-host` (40ms/lần) lấy text + toạ độ.
  4. Lặp lần nữa, bấm **Undo** trong lúc toast còn sống, rồi reload.
- **Kết quả mong đợi**: menu mở với Reply/Forward/Pin/Edit/Delete + reaction; toast ở **đáy, canh giữa**; Undo khôi phục message và **persist sau reload**.

### chat-redesign-13 — Thread panel: checkbox "Also send to #channel"

- **Business rule**: Chưa có business doc — spec P2.13.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Tìm lối vào thread panel từ UI (context menu / hover action / thread summary).
  2. Mở thread → đọc khu vực dưới ô reply.
- **Kết quả mong đợi**: có checkbox "Also send to #{channel}" dưới ô trả lời.

### chat-redesign-14 — Activity: chip All/Mentions/Reminders/Unread + nhóm theo thời gian

- **Business rule**: [`notifications.dod.md`](../../business/notifications.dod.md)
- **Realtime**: Không
- **Bước thực hiện**:
  1. Tìm lối vào trang Activity từ rail.
  2. Trên trang: đọc tablist + các heading nhóm.
  3. Bấm "Snooze 10m" trên 1 reminder, đọc network + console + toast.
- **Kết quả mong đợi**: 4 chip kèm số đếm; row gom dưới Today / Earlier this week / tên tháng; Snooze gọi API thành công (nếu migration đã apply).

### chat-redesign-15 — Create channel: tên gõ vào normalise live thành slug

- **Business rule**: Chưa có business doc — spec P2.15: gõ "Thiết kế V1" → `thiet-ke-v1`.
- **Realtime**: Không
- **Bước thực hiện**:
  1. New channel → gõ **từng ký tự** (`pressSequentially`) chuỗi `Thiết kế V1`, đọc `value`.
  2. So sánh với trường hợp paste cả chuỗi một lần (`fill`).
- **Kết quả mong đợi**: cả hai cách đều ra `thiet-ke-v1`.

### chat-redesign-16 — Calendar: Month/Week/Day, mini-month, đường "now", popover Edit/Delete

- **Business rule**: [`calendar.dod.md`](../../business/calendar.dod.md)
- **Realtime**: Không
- **Bước thực hiện**:
  1. Rail → Calendar: đọc segmented control + mini-month.
  2. Chuyển Week → đo `.cal-now` (vị trí `top` so với giờ hiện tại).
  3. Về Month → click 1 event → đọc popover.
- **Kết quả mong đợi**: đủ Month/Week/Day; mini-month hiện tháng hiện tại; đường "now" đúng vị trí giờ hiện tại; popover có Edit + Delete.

### chat-redesign-17 — Settings dialog: theme card, text size, density, quiet hours, About

- **Business rule**: Chưa có business doc — spec P2.17.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Rail Settings → More settings.
  2. Tab Notifications: quiet hours + "Let @mentions through".
  3. Tab Appearance: đo kích thước 3 theme card + preview bên trong.
  4. Tab About.
- **Kết quả mong đợi**: Theme là 3 **card có preview** (System/Light/Dark), có text size + density; Notifications có quiet hours + "Let @mentions through"; About có version + trạng thái connection.

### chat-redesign-18 — 390px: một pane, slide vào/ra, rail thành bottom tab bar

- **Business rule**: Chưa có business doc — spec P3.18.
- **Realtime**: Không
- **Bước thực hiện**:
  1. **Resize** viewport 390×844 (không emulate device).
  2. Đo vị trí rail / sidebar / main.
  3. Mở 1 channel → đo lại; bấm Back → đo lại.
  4. Đo `flex-direction` thực tế của `.rail-top` + toạ độ từng nút rail.
- **Kết quả mong đợi**: mỗi lúc chỉ 1 pane; mở channel thì conversation trượt vào, Back quay lại; rail nằm **đáy** và các nút xếp **ngang** như tab bar.

### chat-redesign-19 — 390px: Details mở dạng bottom sheet chạm đáy màn hình

- **Business rule**: Chưa có business doc — spec P3.19.
- **Realtime**: Không
- **Bước thực hiện**:
  1. 390px, mở channel → bấm tên channel.
  2. Đo rect của `.info-modal`: khoảng cách từ mép dưới panel tới mép dưới viewport, border-radius, width.
  3. Esc.
- **Kết quả mong đợi**: full width, bo góc trên, **mép dưới trùng mép dưới viewport**; Esc đóng.

### chat-redesign-20 — 900px: hai pane, Details overlay

- **Business rule**: Chưa có business doc — spec P3.20.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Resize 900×900, mở channel + Details.
  2. Đo rail/sidebar/main + `position` của Details + width `.bubble-list`.
- **Kết quả mong đợi**: rail 56px + sidebar + chat (2 pane); Details `fixed` đè lên, chat **không** co lại.

---

## Case Status

| Case ID | Trạng thái lần chạy gần nhất | Ngày | Bug liên quan |
|---------|-------------------------------|------|----------------|
| chat-redesign-01 | Pass | 2026-11-24 | - |
| chat-redesign-02 | Fail | 2026-11-24 | BUG-009 |
| chat-redesign-03 | Pass | 2026-11-24 | - |
| chat-redesign-04 | Pass | 2026-11-24 | - |
| chat-redesign-05 | Pass | 2026-11-24 | - |
| chat-redesign-06 | Pass | 2026-11-24 | - |
| chat-redesign-07 | Pass | 2026-11-24 | - |
| chat-redesign-08 | Pass | 2026-11-24 | - |
| chat-redesign-09 | Pass | 2026-11-24 | - |
| chat-redesign-10 | Pass | 2026-11-24 | - |
| chat-redesign-11 | Fail | 2026-11-24 | BUG-006 |
| chat-redesign-12 | Pass | 2026-11-24 | - |
| chat-redesign-13 | Chưa chạy (blocked — không có lối vào UI) | 2026-11-24 | IMP-33 |
| chat-redesign-14 | Pass (trang) / Blocked (Snooze + lối vào) | 2026-11-24 | IMP-34, IMP-35 |
| chat-redesign-15 | Fail | 2026-11-24 | BUG-007 |
| chat-redesign-16 | Pass | 2026-11-24 | - |
| chat-redesign-17 | Pass | 2026-11-24 | - |
| chat-redesign-18 | Fail (rail) / Pass (pane) | 2026-11-24 | BUG-008 |
| chat-redesign-19 | Fail | 2026-11-24 | BUG-008 |
| chat-redesign-20 | Pass | 2026-11-24 | - |

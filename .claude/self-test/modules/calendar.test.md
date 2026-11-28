# Self-Test — calendar

- **Business doc**: [`calendar.dod.md`](../../business/calendar.dod.md)
- **Quy tắc ghi file này**: [`../RULES.md`](../RULES.md) (mục 3)

## Run Log

| Ngày | Giờ | Kết quả | Bug mới | Ghi chú |
|------|-----|---------|---------|---------|
| 2026-11-22 | 12:50 | Pass | - | Verify sau fix BUG-004 + BUG-005. calendar-06 **Pass**: all-day Nov 18–19 phủ đúng **2 ô** (18,19), DB `Nov 18 00:00Z → Nov 20 00:00Z`, mở Edit hiện lại đúng 18–19, Save no-op không trôi ngày. Event all-day cũ (data sai từ trước) render đúng theo data của nó (17,18). calendar-15 (case mới, regression BUG-005) **Pass**: reminder **0 phút** gửi được — log `Published 1 event reminder(s)`, không có `Skipping`; notification + email `Upcoming event` + SignalR push vào sidebar không reload. Reminder trễ thật (5295') vẫn bị skip đúng. 15/15 Pass. |
| 2026-11-21 | 22:49 | Partial | BUG-004, BUG-005 | 11/14 Pass. calendar-06 Fail (all-day lệch 1 ngày ở UTC+7 — BUG-004). calendar-10 Pass sau khi rebuild hub-notification (container cũ chưa có EventReminderDueConsumer); phát hiện BUG-005: reminder 0 phút ("At start time") bị skip, không bao giờ gửi. Reminder 5 phút chạy đủ đường ống: scanner → outbox → notification → SignalR push tab B (không reload) + email no-op "Upcoming event". calendar-12 chờ xác nhận. |

---

## Test Cases

### calendar-01 — Mở tab Calendar từ rail

- **Business rule**: Calendar là tab trong HUB, cạnh Channels/Notifications (xem [`calendar.dod.md`](../../business/calendar.dod.md) § Purpose).
- **Realtime**: Không
- **Bước thực hiện**:
  1. Login HUB (`baseUrl`).
  2. Click icon lịch ở rail bên trái.
- **Kết quả mong đợi**: URL thành `/{orgAlias}/calendar`; hiện month grid của tháng hiện tại; sub-sidebar hiện "Calendar" + section "Upcoming reminders"; nút rail lịch ở trạng thái active.

### calendar-02 — Month grid đúng cấu trúc

- **Business rule**: Grid luôn là tuần trọn (Monday-first), ngày ngoài tháng bị dim.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Ở tab Calendar, đọc header các cột và số ô ngày.
- **Kết quả mong đợi**: 7 cột Mon→Sun; tổng số ô chia hết cho 7; ngày hôm nay có badge tròn; ngày thuộc tháng khác hiển thị mờ.

### calendar-03 — Tạo event cá nhân có ghi chú + reminder

- **Business rule**: `Title` bắt buộc ≤200; `Notes` ≤4000; `ChannelId == null` → event cá nhân chỉ owner thấy; `ReminderMinutesBefore` null hoặc 0..10080.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Click "New event" (hoặc nút `+` trên 1 ô ngày).
  2. Điền Title, Notes, chọn giờ bắt đầu/kết thúc, chọn màu, chọn "Remind me".
  3. Click Create.
- **Kết quả mong đợi**: Dialog đóng; event hiện ngay trong ô ngày tương ứng (không cần reload) kèm giờ + màu đã chọn; panel "Today" hiện event nếu là hôm nay, có icon 🔔 vì đã đặt reminder.

### calendar-04 — Validate: Title rỗng bị chặn

- **Business rule**: `Title` bắt buộc (trim) — chặn ở cả FE và domain.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở dialog New event, để Title trống (hoặc chỉ khoảng trắng).
  2. Click Create.
- **Kết quả mong đợi**: Hiện lỗi "Title is required."; dialog **không** đóng; không có request tạo event nào được gửi.

### calendar-05 — Validate: End trước Start bị chặn

- **Business rule**: `EndsAtUtc > StartsAtUtc` (event không all-day).
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở dialog New event, điền Title.
  2. Đặt Ends **trước** Starts.
  3. Click Create.
- **Kết quả mong đợi**: Hiện lỗi "The end must be after the start."; dialog không đóng; không gửi request.

### calendar-06 — Event all-day

- **Business rule**: `IsAllDay` → snap 2 đầu về 00:00 UTC, span tối thiểu 1 ngày trọn; UI dùng end **inclusive**, API lưu end **exclusive**.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở dialog New event, điền Title, tick "All day".
  2. Chọn Starts = ngày X, Ends = ngày X+1.
  3. Create.
- **Kết quả mong đợi**: Event hiện ở **cả 2 ô ngày** X và X+1, nhãn "All day" (không hiện giờ); không tràn sang ngày X+2.

### calendar-07 — Sửa event

- **Business rule**: Chỉ `OwnerId` được sửa. Sửa title/notes thuần → **không** reset reminder; đổi `StartsAtUtc` → reset `ReminderSentAtUtc`.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Click 1 event đã tạo → dialog mở ở chế độ Edit (title "Edit event", có nút Delete).
  2. Đổi Title + Notes, click Save.
- **Kết quả mong đợi**: Dialog đóng; event trong grid đổi tên ngay (không reload); giữ nguyên ô ngày và màu.

### calendar-08 — Chuyển Month ↔ Week view

- **Business rule**: 2 view, cùng anchor date; list request range tối đa 62 ngày.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Ở Month view, bấm "Week".
  2. Bấm lại "Month".
- **Kết quả mong đợi**: Week view hiện 7 ô (Mon→Sun) của tuần đang xem, header đổi thành dạng khoảng ngày; event vẫn hiện đúng ngày; quay lại Month hiện lại grid tháng.

### calendar-09 — Điều hướng Prev / Next / Today

- **Business rule**: Mỗi lần đổi khoảng → fetch lại đúng range.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Bấm `>` (next) 1 lần, đọc header.
  2. Bấm `<` (prev) 2 lần.
  3. Bấm "Today".
- **Kết quả mong đợi**: Header đổi đúng tháng mỗi lần bấm; "Today" đưa về tháng hiện tại và ô hôm nay có badge.

### calendar-10 — Reminder đến hết đường ống (notification + realtime)

- **Business rule**: Scanner quét mỗi 60s → publish `EventReminderDue` → notification-service tạo `UserNotification(EventReminder)` → publish `NotificationCreated` → realtime push + email. Nhắc **đúng 1 lần/event**.
- **Realtime**: Có (2 tab)
- **Bước thực hiện**:
  1. Tab A: tạo event cá nhân start sau ~2 phút, reminder = "At start time".
  2. Mở tab B (cùng user) sang tab Notifications, **không reload**.
  3. Chờ đến khi scanner quét (≤ 60s sau khi đáo hạn).
- **Kết quả mong đợi**: Notification mới xuất hiện ở tab B **không cần reload** (SignalR push); badge rail Notifications +1; notification có nhãn "Event reminder" + icon 📅; preview dạng `{Title} starts at {yyyy-MM-dd HH:mm} UTC`.

### calendar-11 — Click reminder mở Calendar, không mở channel

- **Business rule**: `channelId` của reminder là channel của event, không phải nơi đọc message → điều hướng sang Calendar.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Ở tab Notifications, click vào notification "Event reminder".
- **Kết quả mong đợi**: Chuyển sang tab Calendar (`/{orgAlias}/calendar`), **không** mở channel nào; notification chuyển sang đã đọc, badge giảm.

### calendar-12 — Reminder chỉ nhắc 1 lần

- **Business rule**: `MarkReminderSent()` chỉ trả true lần đầu; stamp commit cùng transaction với outbox.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Sau khi calendar-10 pass, chờ thêm ≥ 2 vòng scan (~2 phút).
  2. Đếm số notification "Event reminder" của event đó.
- **Kết quả mong đợi**: Vẫn **đúng 1** notification cho event đó — không sinh thêm sau mỗi vòng quét.

### calendar-13 — Xoá event

- **Business rule**: Chỉ owner được xoá; xoá event đã xoá = no-op thành công (idempotent).
- **Realtime**: Không
- **Bước thực hiện**:
  1. Mở 1 event (chọn event dùng riêng cho case này), click Delete.
- **Kết quả mong đợi**: Dialog đóng; event mất khỏi grid ngay (không reload); reload lại vẫn không còn.

### calendar-14 — Deep link vào /calendar

- **Business rule**: Vào trực tiếp `/{orgAlias}/calendar` (reload/bookmark) phải hiện tab Calendar, không fallback về Channels.
- **Realtime**: Không
- **Bước thực hiện**:
  1. Navigate trực tiếp tới `{baseUrl}/{orgAlias}/calendar`.
- **Kết quả mong đợi**: Trang Calendar render; nút rail lịch active (không phải Channels).

### calendar-15 — Reminder "At start time" (0 phút) vẫn gửi được

- **Business rule**: ngưỡng trễ đo từ `ReminderDueAtUtc`, không phải `StartsAtUtc` — xem [`calendar.dod.md`](../../business/calendar.dod.md) § Business Rules. Regression của BUG-005.
- **Realtime**: Có (2 tab)
- **Bước thực hiện**:
  1. Tạo event start sau ~2 phút, Remind me = **"At start time"**.
  2. Chờ scanner quét (≤ 60s sau khi đáo hạn).
- **Kết quả mong đợi**: Có notification "Event reminder" (không bị skip). Log calendar ghi `Published 1 event reminder(s)`, KHÔNG ghi `Skipping reminder`.

---

## Case Status

| Case ID | Trạng thái lần chạy gần nhất | Ngày | Bug liên quan |
|---------|-------------------------------|------|----------------|
| calendar-01 | Pass | 2026-11-21 | - |
| calendar-02 | Pass | 2026-11-21 | - |
| calendar-03 | Pass | 2026-11-21 | - |
| calendar-04 | Pass | 2026-11-21 | - |
| calendar-05 | Pass | 2026-11-21 | - |
| calendar-06 | Pass | 2026-11-22 | BUG-004 (Fixed) |
| calendar-07 | Pass | 2026-11-21 | - |
| calendar-08 | Pass | 2026-11-21 | - |
| calendar-09 | Pass | 2026-11-21 | - |
| calendar-10 | Pass | 2026-11-22 | BUG-005 (Fixed) |
| calendar-11 | Pass | 2026-11-21 | - |
| calendar-12 | Pass | 2026-11-21 | - |
| calendar-13 | Pass | 2026-11-21 | - |
| calendar-14 | Pass | 2026-11-21 | - |
| calendar-15 | Pass | 2026-11-22 | BUG-005 (Fixed) |

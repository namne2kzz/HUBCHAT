# Calendar — Business Doc

## Update Log

| Ngày | Giờ | Title | Thay đổi |
|------|-----|-------|----------|
| 2026-12-03 | 21:08 | Popup nhắc meeting (kiểu Teams) | Reminder trước meeting ngoài việc tạo notification in-app cho **toàn bộ thành viên kênh** (đã có sẵn: `ReminderDispatcher` → `EventReminderDue` → `EventReminderDueConsumer`) nay còn hiện **card nhỏ góc phải dưới** — vì noti ở chuông dễ bị bỏ qua, mà lời nhắc đọc sau khi họp đã bắt đầu thì vô nghĩa. Card hiện **tiêu đề + giờ bắt đầu (theo timezone người xem)** + nút **Join** (mở kênh rồi bật thẳng pre-join của call, dùng lại `requestCall()`) và **Dismiss**. **Tự ẩn sau 12 giây**, nhưng **dừng đếm khi rê chuột/focus vào card** (tránh biến mất lúc đang đọc hoặc đang với tay bấm Join). **Dismiss chỉ ẩn card, KHÔNG đánh dấu đã đọc** — noti vẫn nằm nguyên ở chuông. Event cá nhân (`channelId = null`) vẫn hiện card nhưng **không có nút Join** vì không có phòng để vào. z-index 1280: trên call window (1250), dưới incoming-call (1300) vì cuộc gọi đang đổ chuông gấp hơn. Backend **không sửa dòng nào** — `NotificationDto` vốn đã có đủ `preview`/`channelId`/`occursAtUtc`. |
| 2026-12-03 | 20:56 | Event mời đích danh + nút Join | Thêm **loại event thứ 3**. Trước đây chỉ có (1) event cá nhân `ChannelId = null` chỉ chủ thấy, và (2) event gắn kênh — **mọi thành viên kênh** thấy (query: `(ChannelId == null && OwnerId == tôi) \|\| (ChannelId != null && tôi là member kênh)`). Nay tạo event từ Calendar có ô **Invite people**: chọn người → **tự mở group DM** với đúng nhóm đó (`OpenGroupDm`) → event gắn vào kênh vừa tạo. **Không có bảng attendee** — kênh chính là danh sách người tham gia, nên không phải đổi schema và backend **không sửa dòng nào**. Giới hạn 2–7 người mời là ràng buộc sẵn có của `OpenGroupDm`; mời đúng nhóm đã từng tạo thì dùng lại kênh cũ (group định danh bằng tập thành viên). **Nút Join** (icon máy quay) trên popover event: mở kênh rồi bật thẳng pre-join của call, qua `ChannelService.requestCall()` + effect bên channel page. Join **ẩn sau 6 tiếng kể từ lúc event KẾT THÚC** (`endsAtUtc`, không phải lúc bắt đầu — để họp kéo dài vẫn join được suốt buổi); đo bằng signal tick mỗi phút nên nút tự biến mất kể cả khi popover đang mở. **"Open chat" vẫn còn sau 6h** — cuộc trò chuyện sống lâu hơn cuộc gọi. Chưa có RSVP. |
| 2026-11-22 | — | Reminder hiện giờ theo timezone người xem | Preview bỏ hậu tố `UTC`; `EventReminderDue.StartsAtUtc` được lưu vào `notifications.OccursAtUtc` và client format theo `ui.timezone` (IANA) của user, đọc từ DASHBOARD qua dashboard-gateway. HUB **More settings → tab Time & date** hiện zone đang dùng (read-only, link sang Dashboard để sửa). |
| 2026-11-22 | 12:50 | Fix BUG-004 + BUG-005 | (1) Reminder: độ trễ đo từ `ReminderDueAtUtc` (không phải `StartsAtUtc`) + ngưỡng `MaxLateness = 10 phút` → reminder "At start time" (0 phút) gửi được. (2) All-day: FE gửi/đọc ngày bằng **UTC midnight** (`fromDateInputUtc`/`toDateInputUtc`/`addDaysUtc`), và `eventTouchesDay()` so all-day trên UTC day window (event có giờ vẫn so local) → hết lệch 1 ngày ở timezone ≠ UTC. |
| 2026-11-21 | 22:50 | Self-test E2E: 2 bug đã biết | Chạy 14 case UI (11 Pass). Ghi nhận 2 lỗi **chưa fix**: (1) BUG-004 — event all-day lệch 1 ngày ở timezone ≠ UTC vì FE gửi local midnight; (2) BUG-005 — reminder `ReminderMinutesBefore = 0` ("At start time") bị guard "đã bắt đầu" skip nên **không bao giờ gửi**, trái với rule "nhắc đúng 1 lần". Reminder ≠ 0 đã kiểm chứng chạy đủ: scanner → outbox → notification → SignalR + email. |
| 2026-11-21 | — | Khởi tạo document + impl Phase 1 | calendar-service: CRUD event + notes + reminder 1 lần/event. `ChannelId` nullable (personal vs channel). Publish `EventReminderDue` (outbox) → notification-service tạo `UserNotification(EventReminder)` → email + SignalR tự động. Mirror `ChannelMember` từ `ChannelMemberAdded`/`Removed`. |

---

## Purpose
Lịch nằm **trong HUB** (tab cạnh Channels, như MS Teams), cho user tạo event có **ghi chú** và được **nhắc trước** khi event bắt đầu. Event có thể là lịch **cá nhân** hoặc lịch của một **channel** (cả team thấy + được nhắc).

Phase 1 **chưa có**: meeting/video, mời-chấp nhận (attendee), lặp lại (recurring).

## Key Entities & Relationships
- `CalendarEvent` (aggregate): `WorkspaceId`, `ChannelId?`, `OwnerId`, `Title`, `Notes?`, `StartsAtUtc`, `EndsAtUtc`, `IsAllDay`, `Color?`, `ReminderMinutesBefore?`, `ReminderSentAtUtc?`, `ReminderDueAtUtc?`.
  - `ChannelId == null` → event **cá nhân**, chỉ `OwnerId` thấy.
  - `ChannelId != null` → event của **channel**, mọi member của channel thấy + được nhắc.
- `ChannelMember` (projection, không phải aggregate): `(ChannelId, UserId)` — bản sao local của membership bên chat-service, cập nhật qua integration event. Tồn tại để scanner resolve người nhận bằng query local, không gọi mạng trong vòng lặp mỗi phút.
- DB `hub_calendar`. Publish `EventReminderDue` (outbox). Consume `ChannelMemberAdded`, `ChannelMemberRemoved`.
- `NotificationType.EventReminder = 3` (notification-service) — chỉ append, không đánh số lại vì là wire format.

## Business Rules & Invariants
- `Title` bắt buộc, trim, ≤ 200 ký tự. `Notes` ≤ 4000 ký tự.
- `EndsAtUtc > StartsAtUtc`. Riêng `IsAllDay`: snap cả 2 đầu về 00:00 UTC, span tối thiểu 1 ngày trọn.
- `ReminderMinutesBefore`: null (không nhắc) hoặc 0..10080 (≤ 7 ngày).
- **Chỉ `OwnerId` được sửa/xoá** — kể cả event của channel. Member channel chỉ có quyền **đọc**.
- Tạo event gắn channel: phải **là member** của channel đó (403 nếu không) — nếu không, bất kỳ user đã login cũng nhét được event vào lịch channel private.
- `GET` list: `from`/`to` bắt buộc, khoảng **tối đa 62 ngày** — chặn client quét cả năm trong 1 request.
- List trả event **overlap** khoảng (không phải "start trong khoảng") — event nhiều ngày phải hiện ở mọi ngày nó phủ.
- **Nhắc đúng 1 lần / event**: `MarkReminderSent()` chỉ trả true cho lần gọi đầu. Stamp `ReminderSentAtUtc` commit **cùng transaction** với outbox → crash giữa pass thì rollback cả hai (pass sau retry) hoặc commit cả hai (không ai bị nhắc 2 lần). 2 instance scanner chạy song song cũng chỉ 1 transaction thắng.
- Đổi `StartsAtUtc` hoặc `ReminderMinutesBefore` → **reset** `ReminderSentAtUtc = null` → nhắc lại theo giờ mới.
- Event **đã bắt đầu** thì không nhắc nữa (vẫn claim để scan không đọc lại) — nhắc về meeting đang diễn ra là nhiễu.
- Người nhận reminder resolve lúc **gửi**, không phải lúc tạo event → ai bị remove khỏi channel thì hết được nhắc từ pass kế tiếp.
- `OwnerId` **luôn** là người nhận, kể cả event channel mà mirror membership chưa kịp sync — họ là người đặt nhắc.
- Xoá event đã xoá = **no-op thành công** (idempotent, chịu được double click/retry).

## Main Workflows
1. `GET /api/v1/calendar/events?workspaceId=&from=&to=&channelId=` → list event visible overlap khoảng.
2. `POST /api/v1/calendar/events` → tạo (201).
3. `PUT /api/v1/calendar/events/{id}` → sửa (chỉ owner).
4. `DELETE /api/v1/calendar/events/{id}` → xoá (chỉ owner, 204).
5. **Luồng nhắc lịch** (tự động, mỗi 60s):
   ```
   ReminderScannerService (BackgroundService)
     → query event: ReminderDueAtUtc <= now AND ReminderSentAtUtc IS NULL  (partial index)
     → MarkReminderSent() + publish EventReminderDue / người nhận  (outbox, cùng transaction)
     → notification-service: EventReminderDueConsumer
         → UserNotification(EventReminder), dedupe (UserId, SourceId=EventId, Type)
         → publish NotificationCreated (outbox)
             ├→ NotificationCreatedEmailConsumer  → email    (đã có sẵn, không sửa)
             └→ realtime-service                  → SignalR  (đã có sẵn, không sửa)
   ```
6. `ChannelMemberAdded`/`ChannelMemberRemoved` → cập nhật mirror `channel_members`.

## Definition of Done
- [ ] CRUD event chạy qua gateway (`/api/v1/calendar/*`), auth bằng JWT dùng chung.
- [ ] Reminder đến đúng 1 lần: in-app notification + SignalR push + email.
- [ ] Event channel: member thấy + được nhắc; non-member bị 403 khi tạo.
- [ ] Đổi giờ event → được nhắc lại theo giờ mới.
- [ ] Month view + week view, tạo/sửa/xoá từ UI.

## Edge Cases & Notes
- **Email chưa gửi thật**: `IEmailSender` của notification-service đang là `NoOpEmailSender`. Reminder email chỉ đi khi cấu hình SMTP thật — không phải việc của calendar-service, bật sau không cần sửa code calendar.
- **Mirror membership chỉ có data từ lúc deploy**: `channel_members` populate bằng integration event, nên channel tạo **trước** khi service này chạy sẽ trống. Cần backfill 1 lần (script gọi Chat API) nếu muốn dùng lịch channel trên data cũ. Lịch cá nhân (`ChannelId = null`) không bị ảnh hưởng.
- **Ngưỡng trễ của reminder đo từ `ReminderDueAtUtc`, KHÔNG phải `StartsAtUtc`** (fix BUG-005): reminder "At start time" có due == start, nên nếu so với start thì mọi pass đều thấy "đã bắt đầu" và bỏ qua → option đó chết. Giờ bỏ qua chỉ khi `nowUtc - ReminderDueAtUtc > MaxLateness (10 phút)`.
- **Ngày all-day là ngày trên lịch, lưu/đọc bằng UTC midnight** (fix BUG-004): FE dùng `fromDateInputUtc`/`toDateInputUtc`/`addDaysUtc`. Dùng local midnight thì ở UTC+7 "Nov 18" thành `Nov 17 17:00Z` rồi bị `start.Date` truncate xuống Nov 17. Tương ứng, `eventTouchesDay()` so all-day trên **UTC** day window — so local sẽ khiến exclusive end (UTC midnight) rơi vào ô ngày kế và vẽ thừa 1 ô. Event **có giờ** vẫn so local vì nó là instant thật, phải hiện theo giờ người xem.
- **Service chết > 1 phút đúng lúc đáo hạn**: nếu sống lại mà event đã bắt đầu thì bỏ nhắc (có log warning). Chấp nhận được ở Phase 1.
- **Timezone**: lưu toàn bộ UTC. Hiển thị theo `ui.timezone` của user (IANA id, nguồn ở DASHBOARD, HUB chỉ đọc); chưa set thì theo timezone browser. Reminder preview mang `OccursAtUtc` (instant) để client format — **không** ghi cứng UTC nữa. Email thì vẫn UTC (format server-side, xem IMP-31).
- `ReminderDueAtUtc` là **cột lưu**, không phải computed — EF không translate được `AddMinutes` trên cột nullable vào WHERE, mà scanner cần filter + index trên nó.
- Batch scan tối đa 200 event/pass; phần còn lại pass sau 1 phút xử lý.
- Chưa có: recurring (RRULE), attendee/invite, snooze, nhắc nhiều lần, drag-to-move trên grid.

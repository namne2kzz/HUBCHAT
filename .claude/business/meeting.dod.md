# Meeting — Business Doc (PLANNED — P4)

## Update Log

| Ngày | Giờ | Title | Thay đổi |
|------|-----|-------|----------|
| 2026-12-01 | 22:21 | Bật video trong call | Call đã chạy **có camera**, không còn audio-only. Pre-join cho chọn camera + xem preview; trong call có nút bật/tắt camera; tile hiện video khi có, avatar khi không. **Camera luôn mặc định TẮT** mỗi lần mở pre-join (không nhớ trạng thái bật), chỉ nhớ *thiết bị* đã chọn. Camera bị từ chối/bận không làm hỏng call — vẫn vào được bằng audio. **Không đổi được camera giữa cuộc gọi** (quyết định sản phẩm): muốn đổi thì rời call rồi vào lại, chọn ở pre-join. Khác với micro/loa — hai thứ đó đổi được giữa call vì chỉ là `switchActiveDevice` trên track đang chạy, trong khi đổi camera phải publish lại track nên phía người khác hình sẽ tắt/bật lại. `switchDevice()` giới hạn kiểu ở `'audioinput' \| 'audiooutput'` nên TypeScript chặn sẵn việc truyền `'videoinput'`. Token LiveKit không đổi: grant `video` vốn đã cho phép cả hai. Meeting-service (`Meeting` entity, lobby, recording) vẫn thuộc P4, chưa làm. |
| 2026-08-01 | 20:18 | Khởi tạo document | Tạo stub — sẽ hoàn thiện ở P4 |

---

## Purpose
Audio/video call + screen share trong kênh, dùng **LiveKit self-host** (WebRTC). Trừu tượng `IMeetingProvider`.

## Business Rules (dự kiến)
- `Meeting` (room, participants, recording), lobby/permission, publish `MeetingStarted/Ended`.

> Chi tiết hoàn thiện khi build meeting-service (P4).

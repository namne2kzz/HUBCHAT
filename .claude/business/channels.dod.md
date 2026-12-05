# Channels — Business Doc

## Update Log

| Ngày | Giờ | Title | Thay đổi |
|------|-----|-------|----------|
| 2026-12-03 | 20:23 | Đặt tên lại cho group DM | Group DM giờ **đổi tên được**: Details → tab **About** → card **Group name** → Edit. Chưa đặt tên thì vẫn hiển thị ghép từ thành viên như cũ ("An, Bình, +2"); đặt rồi thì tên đó thắng ở **mọi chỗ** (sidebar, header, welcome panel). Backend **không đổi dòng nào** — `UpdateChannel` vốn đã nhận `name` và không chặn group DM; vấn đề nằm ở FE: 3 chỗ tính tên đều bỏ qua `ch.name` và luôn ghép từ member. Phân biệt "đã đặt tên" bằng util chung `isGeneratedGroupName()`: tên server tự sinh có dạng `gdm-` + 32 ký tự hex (hash của member ids, chỉ để định danh, không phải nhãn). **Quyền**: chỉ Owner/Admin đổi được — khớp đúng check của `UpdateChannel`, nên nút Edit **ẩn** với member thường thay vì bấm vào rồi nhận 403. Người tạo group là Owner, các thành viên thêm vào là Member. Tên rỗng bị bỏ qua (server coi blank = giữ nguyên, gửi lên sẽ đóng editor mà không đổi gì). |
| 2026-10-18 | — | Fix lỗ hổng: public→private chưa gỡ người xem | `ChangeVisibility` lúc public→private nay phát `ChannelMadePrivate(ChannelId, MemberIds)`. Realtime index người đang xem mỗi kênh (`IChannelSubscriptions`, Redis, ghi lúc JoinChannel/LeaveChannel/OnDisconnected) → consumer **gỡ mọi connection KHÔNG phải member** khỏi group + evict cache + push `channelAccessRevoked {nowPrivate:true}`. FE (page + sidebar) đóng/ẩn kênh khi `nowPrivate`. Mở private→public **không** phát event (không ai mất quyền). |
| 2026-10-14 | — | Archive/Reopen có phân quyền (CF-13) | `ArchiveChannel` nhận `ActingUserId?`: user bấm nút ⇒ chỉ **Owner/Admin** (check `EnsureCanManageMembersAsync`); caller internal (sprint đóng) truyền `null` ⇒ bỏ qua check. Thêm `Unarchive()` (reopen). Cả hai idempotent (trả `bool`), chỉ phát `ChannelArchivedChanged(ChannelId, IsArchived)` khi thực sự đổi. UI kênh archived ⇒ read-only. |
| 2026-10-04 | — | Find-or-create chống race (MP-3) | Unique `(WorkspaceId, LinkType, LinkExternalId)` (lọc NULL) thay index thường. OpenLinkedThread / FindOrCreateSprintChannel / OpenDirectMessage: 2 request đồng thời → 1 kênh, request thua đọc lại kênh thắng (linked thread: vẫn thêm caller làm member). Migration gỡ link khỏi các thread trùng cũ (giữ cái cũ nhất). Unique violation chưa xử lý → 409 thay vì 500. |
| 2026-08-02 | 13:38 | P3 linked thread | Channel có thể link tới DASHBOARD resource (work item): OpenLinkedThread find-or-create, LinkType/LinkExternalId/Key/Url |
| 2026-08-01 | 20:18 | Khởi tạo document | Tạo doc business ban đầu cho feature Channels (P1) |

---

## Purpose
Kênh chat trong 1 workspace (= Repository/Project của DASHBOARD) để team trao đổi theo chủ đề, hoặc nhắn riêng (DM).

## Key Entities & Relationships
- `Channel` (aggregate root): `WorkspaceId` (= dashboard_repo_id), `Name`, `Slug`, `Type`, `Topic`, `IsPrivate`, `IsArchived`, `CreatedBy`, `Members`.
- `ChannelMember` (trong aggregate): `UserId`, `Role` (`ChannelMemberRole`), `Muted`, `LastReadAt`, `JoinedAt`.
- `ChannelType`: Public(0) · Private(1) · Dm(2) · GroupDm(3).

## Business Rules & Invariants
- Tên kênh bắt buộc (không rỗng); slug tự sinh từ tên (lowercase, non-alnum → '-').
- `Type` Private/Dm/GroupDm ⇒ `IsPrivate = true`.
- Người tạo tự động là **Owner** (`ChannelMemberRole.Owner`).
- Không thêm trùng member (1 user 1 lần trong 1 kênh) — `AddMember` throw `DomainException` nếu đã có.
- Kênh `IsArchived` ⇒ read-only: `EnsureWritable()` chặn post message.
- **Archive/Reopen** chỉ **Owner/Admin** khi do user thực hiện (`ArchiveChannelCommand.ActingUserId` non-null ⇒ check). Caller internal (DASHBOARD đóng sprint) truyền `null` ⇒ không check. Idempotent: archive/reopen lặp lại không phát event lần hai.
- Unique `(WorkspaceId, Slug)`.
- 1 DASHBOARD resource ↔ tối đa 1 thread / workspace: unique `(WorkspaceId, LinkType, LinkExternalId)`.
- Find-or-create (linked thread, sprint channel, DM) **an toàn khi đồng thời**: insert thua race không lỗi mà trả về kênh đã được tạo.

## Main Workflows
1. **Create**: `POST /api/v1/channels` (WorkspaceId, Name, Type, Topic) → tạo kênh + creator=Owner.
2. **List**: `GET /api/v1/channels?workspaceId=` → kênh Public hoặc kênh user là member.
3. **Join**: `POST /api/v1/channels/{id}/members` → thêm caller làm Member (idempotent).
4. **Mark read**: `POST /api/v1/channels/{id}/read` → cập nhật `LastReadAt` của member.

## Definition of Done
- [ ] Invariants enforce trong aggregate (không rải ra controller).
- [ ] Query list dùng `AsNoTracking()` + `Select()`, scope theo workspace + visibility.
- [ ] Unique (WorkspaceId, Slug) + index (WorkspaceId).
- [ ] Unit test: create→owner, private→isPrivate, empty name→throw, add dup→throw, archived→block.

## Edge Cases & Notes
- DM/GroupDm dùng chung `Channel` (Type khác) — DM đúng 2 member là rule ở tầng tạo (P2 hoàn thiện).
- Tên kênh sprint (`sprint-{slug}`) và linked thread khi đụng `(WorkspaceId, Slug)` với kênh khác → **tự thêm hậu tố** (`-2`, `(2)`...) tới khi slug trống, tối đa 20 lần rồi fallback guid-suffix — **không còn 409** (fix 2026-10-18). Idempotency theo link vẫn ưu tiên: cùng sprint/resource luôn trả về đúng kênh đã tạo, không đổi tên nhầm.
- Membership kênh (HUB) khác membership workspace (pull từ DASHBOARD): vào được workspace mới thấy/join kênh.

## Linked discussion threads (P3)
- Channel có thể là **thread thảo luận** gắn 1 DASHBOARD resource: `LinkType` (WorkItem/WikiPage), `LinkExternalId`, `LinkExternalKey` (vd "DASH-142"), `LinkUrl` (deep-link về DASHBOARD).
- `POST /api/v1/channels/linked` (OpenLinkedThread): **find-or-create** theo `(WorkspaceId, LinkType, LinkExternalId)` — nếu đã có thì trả kênh cũ + thêm caller làm member; chưa có thì tạo kênh Public linked.
- Deep-link 2 chiều: DASHBOARD → HUB bằng channelId; HUB → DASHBOARD bằng `LinkUrl`.
- Unique index `(WorkspaceId, LinkType, LinkExternalId)` lọc NULL. Thread trùng sinh ra trước MP-3 bị migration `AddIdempotencyKeys` gỡ link (giữ thread cũ nhất; thread kia thành kênh thường, giữ nguyên message).

# Thiết kế lại UI/UX của Scriberr (bản fork)

Tài liệu này mô tả các luồng mới cho ba chỗ khó dùng nhất: đưa file vào, chọn và tạo cấu hình (profile), và đọc transcript sau khi chép lời.

## 1. Vấn đề của bản hiện tại

| Chỗ | Hiện tại | Hệ quả |
| --- | --- | --- |
| Nhập file | Menu "+" có 7 mục, audio và video là hai mục riêng. Chọn video ở mục audio thì bị báo lỗi. Không nhập được từ Google Drive hay link trực tiếp. | Người dùng phải tải video về rồi upload lại, và phải biết chọn đúng mục. |
| Bắt đầu chép lời | Upload xong file chỉ ở trạng thái "uploaded". Phải bấm icon cây đũa (chọn profile) hoặc cây đũa nâng cao (form 40 tham số) trên từng dòng. | Mỗi file cần thêm 2 đến 3 thao tác, dễ quên. |
| Profile | Hộp chọn profile chỉ hiện tên. Tạo profile là một form dài, không có mẫu sẵn, lỗi (thiếu HF token) chỉ báo khi chạy. | Khó biết profile nào dùng model gì, tạo profile mới mất thời gian. |
| Transcript | Chế độ mặc định là một khối chữ liền. Chế độ có timestamp nằm trong menu ⋮. Muốn nhảy tới đoạn nào phải giữ Ctrl/Cmd và bấm. Tóm tắt chỉ có trong hộp thoại. | Một cuộc họp dài trở thành "một tràng text" khó đọc. |

## 2. Nguyên tắc

1. Một lối vào duy nhất cho mọi nguồn: nút **Import**.
2. Chọn cấu hình ngay lúc nhập, mặc định là chép lời luôn.
3. Profile nhìn là biết: mỗi profile hiện model, ngôn ngữ, tách người nói, thiết bị.
4. Transcript đọc như biên bản: chia theo lượt nói, có tên người nói, mốc thời gian bấm được.
5. Không phá API cũ: mọi thay đổi backend đều là trường hoặc endpoint mới, tuỳ chọn.

## 3. Luồng mới

### 3.1 Nhập (Import)

```
Nút "Import" (header) ─┐
Kéo thả file vào trang ─┼─► Hộp thoại Import
Phím tắt "N"           ─┘     ├─ Tab "Files": audio + video cùng lúc, tự nhận loại, sửa tiêu đề từng file
                              ├─ Tab "Link": YouTube, Google Drive, hoặc link file trực tiếp
                              ├─ Tab "Record": micro / âm thanh hệ thống
                              └─ (Multi-track nằm ở link nhỏ cuối tab Files)
                              Phần dưới cùng: [Profile ▾]  [x] Chép lời ngay sau khi nhập
                              Nút: "Import 3 files"
                         ─► Khay tiến trình góc dưới (hiện % upload thật, ở mọi trang)
                         ─► Danh sách: dòng mới ở trạng thái "Queued"
```

- Lựa chọn profile và ô "Chép lời ngay" được nhớ cho lần sau (localStorage).
- Link Google Drive: dán link chia sẻ dạng `drive.google.com/file/d/<id>/...` hoặc `open?id=<id>`. File phải ở chế độ "Anyone with the link". Server tự tải, tách audio nếu là video.
- Link trực tiếp: chỉ http/https, server chặn địa chỉ nội bộ (localhost, mạng LAN) để tránh bị lợi dụng tải file nội bộ, có giới hạn dung lượng.

### 3.2 Chọn và tạo profile

**Profile picker** (dùng chung trong Import, Transcribe và Settings):

```
┌─────────────────────────────────────────────┐
│ ★ Họp tiếng Việt                    Default │
│   Whisper large-v3 · Tiếng Việt · Speakers  │
├─────────────────────────────────────────────┤
│   Nháp nhanh                                │
│   Whisper small · Auto · CPU                │
├─────────────────────────────────────────────┤
│ + Tạo profile mới                           │
└─────────────────────────────────────────────┘
```

**Hộp thoại Transcribe** (thay hai nút cây đũa): một hộp thoại có picker, nút "Customize" mở trình sửa với tham số của profile đang chọn, có ô "Lưu thành profile mới".

**Trình tạo profile**, hai bước:

1. Chọn điểm xuất phát: *Nháp nhanh*, *Cuộc họp nhiều người*, *Chính xác cao*, *Họp tiếng Việt*, *OpenAI API*, hoặc *Trống*.
2. Form chia hai phần: **Cơ bản** (tên, model, ngôn ngữ, tách người nói, số người nói) và **Nâng cao** (thu gọn). Cột bên phải tóm tắt cấu hình. Lỗi hiện ngay tại chỗ, ví dụ "Pyannote cần Hugging Face token", và chặn nút Lưu.

**Trang Settings > Profiles**: dạng thẻ, mỗi thẻ có Đặt mặc định, Sửa, Nhân bản, Xoá.

### 3.3 Danh sách bản ghi

- Mỗi dòng có nhãn trạng thái bằng chữ (Ready, Queued #2, Transcribing, Done, Failed) thay vì icon khó đoán.
- Nút chính theo trạng thái: Ready → "Transcribe", Failed → "Retry".
- Lọc nhanh theo trạng thái. Trang trống có hướng dẫn nhập file.

### 3.4 Đọc transcript

```
[Tiêu đề]                       [Chat] [⋮]
[Trình phát audio]
┌ Summary ──────────────────────── [Ẩn] ┐
│ (markdown tóm tắt, nếu đã có)          │
│ hoặc nút "Generate summary"            │
└────────────────────────────────────────┘
Speakers: ● Anh Minh  ● Chị Lan  [Rename]
[Conversation | Timeline | Plain]  [🔍 tìm]  [Copy] [Export ▾]
┌────────────────────────────────────────┐
│ ● Anh Minh  00:01:12                   │
│   Đoạn nói liền mạch của một người...  │
│ ● Chị Lan   00:02:40                   │
│   ...                                   │
└────────────────────────────────────────┘
```

- **Conversation** (mặc định): gộp các segment liên tiếp của cùng một người thành một lượt nói. Bấm mốc thời gian để nhảy tới (không cần Ctrl). Lượt đang phát được tô nổi. Nếu không có thông tin người nói thì chia đoạn theo khoảng lặng.
- **Timeline**: từng segment như cũ. **Plain**: khối chữ như cũ, có karaoke.
- Tìm trong transcript: tô các chỗ khớp, đếm số lần, nút lên/xuống.
- Export: TXT, SRT, VTT, JSON, Markdown (có người nói và mốc thời gian, hợp để dán vào Google Docs).
- Khi file chưa xong, trang hiện trạng thái thay cho transcript trống: Ready (nút Transcribe), Queued, Transcribing, Failed (lỗi + Retry).

### 3.5 Sửa transcript

Nút **Edit** trên thanh công cụ mở chế độ sửa. Không có gì được lưu cho tới khi bấm **Save** (hoặc Ctrl+S).

```
Editing · 3 changed lines  [Undo] [Find & replace] [AI cleanup] [Restore original]   [Cancel] [Save]
┃ 0:12  [Anh Minh ▾]  Bấm vào câu để sửa tại chỗ...
┃       ┆ gợi ý AI: ~~chao~~ chào **Scriberr.**   [✓ Accept] [✕ Keep mine]
  0:18  [Chị Lan ▾]   ...
```

- Bấm vào một câu để sửa tại chỗ. Enter lưu câu và sang câu tiếp, Esc bỏ thay đổi của câu đó. Câu đã sửa có vạch màu bên trái.
- Đổi người nói từng câu bằng ô chọn, có "+ New speaker". Đổi tên người nói cho cả file vẫn dùng **Rename speakers** như cũ.
- **Find & replace** cho cả transcript, có Whole word và Match case, hiện số chỗ khớp trước khi thay.
- **Undo** (Ctrl+Z) lùi từng bước, tối đa 50 bước, kể cả một lần Replace all hay Accept all.
- Lần sửa đầu tiên giữ lại bản máy chép. **Restore original** đưa transcript về bản đó. File đã sửa có nhãn "Edited".
- Khi sửa chữ của một câu, thời gian từng từ trong câu được chia đều lại, để Timeline và Plain vẫn chạy và tô theo audio.

### 3.6 Cải thiện tự động

- **Vocabulary** (trong profile, phần "Names and corrections"): danh sách tên riêng, thuật ngữ. Với Whisper và OpenAI, danh sách được gửi làm initial prompt để mô hình viết đúng ngay từ đầu. AI cleanup cũng dùng danh sách này.
- **Fix words automatically**: bảng "nghe thành → viết thành" theo từng profile, ví dụ `scriber → Scriberr`. Áp vào mọi transcript làm bằng profile đó ngay khi chép xong. Chỉ khớp nguyên từ, không phân biệt hoa thường, nhận đúng chữ có dấu.
- **AI cleanup**: dùng mô hình LLM đã cấu hình (mô hình mặc định của Summary). Gửi transcript theo từng lô 40 câu có đánh số, yêu cầu sửa dấu câu, chính tả, bỏ từ đệm, giữ nguyên ngôn ngữ, không gộp hay tách câu. Kết quả chỉ là gợi ý: mỗi câu hiện phần khác nhau để Accept hoặc Keep mine, có Accept all. Mốc thời gian không đổi.

## 4. Thay đổi backend

| Thay đổi | Chi tiết |
| --- | --- |
| `profile_id` khi upload | `POST /transcription/upload`, `/upload-video`, `/youtube` nhận thêm `profile_id` (tuỳ chọn). Có thì xếp hàng chép lời ngay bằng profile đó. |
| `POST /transcription/import-url` | Body `{url, title?, profile_id?}`. Nhận diện YouTube (yt-dlp), Google Drive (tải trực tiếp), link http(s) khác (tải trực tiếp). Video được tách audio bằng ffmpeg. Chặn địa chỉ nội bộ, giới hạn dung lượng. |
| `PUT /transcription/:id/transcript` | Body `{segments:[{text, speaker}]}` theo đúng thứ tự segment đã lưu. Giữ các trường khác của JSON. Lần sửa đầu lưu bản gốc vào cột mới `original_transcript`. |
| `POST /transcription/:id/transcript/revert` | Trả transcript về bản gốc. |
| `POST /transcription/:id/transcript/cleanup` | Gọi LLM đã cấu hình, trả `{model, changes:[{index, before, after}], failed_batches}`, không lưu gì. |
| `text_replacements` trong tham số | Mảng JSON `{from, to}`, áp khi lưu kết quả chép lời. Chép lại một file sẽ xoá bản gốc cũ vì đã có bản máy chép mới. |
| Gom logic xếp hàng | Một hàm dùng chung cho upload, video, YouTube, import-url và auto-transcription. |

## 5. Ngoài phạm vi lần này

- Đồng bộ cả thư mục Google Drive (cần OAuth hoặc rclone): vẫn dùng được với thư mục theo dõi sẵn có của Scriberr.
- Xuất thẳng sang Google Docs (cần OAuth). Bản Markdown export là bước trung gian.
- Dịch giao diện sang tiếng Việt.

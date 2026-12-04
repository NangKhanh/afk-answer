# Luyện thi tự động – bản thử

Extension Chrome Manifest V3 chạy cục bộ, chưa cần phát hành lên Chrome Web Store.

## Cài đặt

1. Mở `chrome://extensions`.
2. Bật **Developer mode**.
3. Chọn **Load unpacked** và trỏ đến thư mục này.
4. Mở trang luyện thi, bấm icon extension, chọn bộ đáp án rồi bấm **Start**.

## Thêm bộ đề / đáp án

Sửa `answers.js`. `question` là nội dung câu hỏi dùng để nhận diện câu đang hiển thị; `answer` là nguyên văn text của lựa chọn cần bấm. Có thể thêm nhiều bộ trong object `QUIZ_ANSWER_SETS`.

## Cách xử lý khi không có đáp án trong bank

Nếu câu hiện tại không khớp câu nào trong bank, extension chọn lựa chọn đầu tiên theo thứ tự hiển thị rồi bấm **Tiếp**. Nếu tìm thấy câu trong bank nhưng không tìm thấy text đáp án tương ứng, extension cũng chọn lựa chọn đầu tiên. Khi nút **Tiếp** biến mất, extension bấm **Kết thúc luyện thi** nếu nút đó có trên trang.

## Giới hạn của bản thử

Trang trong ảnh chưa cho biết cấu trúc HTML. Bản thử dò text câu hỏi, `label`/radio và các nút có chữ **Tiếp** hoặc **Kết thúc luyện thi**. Nếu trang dùng thành phần tùy biến hoặc nội dung câu bị tách thành nhiều khối, cần tinh chỉnh `content.js` theo DOM thực tế. Nếu không nhận diện được câu hỏi hoặc lựa chọn nào trên trang, extension sẽ dừng.

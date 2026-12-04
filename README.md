# Luyện thi tự động – bản thử

Extension Chrome Manifest V3 chạy cục bộ, chưa cần phát hành lên Chrome Web Store.

## Cài đặt

1. Mở `chrome://extensions`.
2. Bật **Developer mode**.
3. Chọn **Load unpacked** và trỏ đến thư mục này.
4. Mở trang luyện thi, bấm icon extension, chọn bộ đáp án rồi bấm **Start**.

## Thêm bộ đề / đáp án

Sửa `answers.js`. `question` là nội dung câu hỏi dùng để nhận diện câu đang hiển thị; `answer` là nguyên văn text của lựa chọn cần bấm. Có thể thêm nhiều bộ trong object `QUIZ_ANSWER_SETS`.

## Giới hạn của bản thử

Trang trong ảnh chưa cho biết cấu trúc HTML. Bản thử dò text câu hỏi, `label`/radio và các nút có chữ **Tiếp** hoặc **Kết thúc luyện thi**. Nếu trang dùng thành phần tùy biến hoặc nội dung câu bị tách thành nhiều khối, cần tinh chỉnh `content.js` theo DOM thực tế. Nếu extension không nhận diện được câu hỏi/đáp án, nó sẽ dừng thay vì tiếp tục bấm.

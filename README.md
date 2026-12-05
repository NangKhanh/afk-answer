# Luyện thi tự động – bản thử

Extension Chrome Manifest V3 chạy cục bộ chỉ phục vụ mục đích nghiên cứu và thử nghiệm tính bảo mật trang web, chưa và sẽ méo bao giờ phát hành lên Chrome Web Store.
Vậy nên nếu như bạn dùng trong các trường hợp khác bạn phải hoàn toàn chịu trách nghiệm hành vi của mình,

## Cài đặt

1. Mở `chrome://extensions`.
2. Bật **Developer mode**.
3. Chọn **Load unpacked** và trỏ đến thư mục này.
4. Mở trang luyện thi, bấm icon extension, chọn bộ đáp án rồi bấm **Start**.

Extension sẽ trả lời câu hỏi trong đề, bấm **Tiếp** ở các câu tiếp theo và kết thúc ở câu cuối. Sau đó extension tải lại trang, bấm **Luyện tất cả** và bắt đầu một vòng mới. Vòng lặp tự dừng khi thanh **Tiến độ theo thời gian luyện** đạt **100%**. Bấm **Dừng** trong popup để ngắt vòng lặp.

Nếu trang đang ở màn hình danh sách chủ đề như ảnh, bấm **Dừng** rồi **Start** trong popup để chạy tiếp từ nút **Luyện tất cả**.

## Thêm bộ đề / đáp án

Sửa `answers.js`. `question` là nội dung câu hỏi dùng để nhận diện câu đang hiển thị; `answer` là nguyên văn text của lựa chọn cần bấm. Có thể thêm nhiều bộ trong object `QUIZ_ANSWER_SETS`.

Nếu câu hỏi có ảnh, extension ưu tiên khớp `imageUrl` với URL ảnh đang hiển thị trên trang; nội dung câu hỏi chỉ dùng để phân biệt thêm khi cần. Nếu câu hiện tại không có URL ảnh, extension ưu tiên các dòng bank có `imageUrl: null` hoặc không có thuộc tính này rồi mới so text. Nếu nhiều dòng cùng text và không thể phân biệt ảnh, extension không chọn bừa đáp án bank mà dùng lựa chọn dự phòng số 1.

Bank nguồn vẫn là mảng trong `answers.js`. Khi bắt đầu mỗi vòng, extension tự chuyển mảng đó thành các `Map` tra cứu theo `imageUrl` và text câu hỏi; các mục trùng khóa được giữ trong danh sách để không ghi đè đáp án.

Sau khi chọn đáp án, extension chỉ chờ tối đa 500 ms để xác nhận lựa chọn đã được chọn khi control có trạng thái checked. Nó không đợi dòng phản hồi đúng/sai. Sau khi bấm **Tiếp**, extension chờ câu hỏi/ảnh đổi và các lựa chọn của câu mới xuất hiện rồi mới tra bank.

## Cách xử lý khi không có đáp án trong bank

Nếu câu hiện tại không khớp câu nào trong bank, extension chọn lựa chọn đầu tiên theo thứ tự hiển thị rồi bấm **Tiếp**. Nếu tìm thấy câu trong bank nhưng không tìm thấy text đáp án tương ứng, extension cũng chọn lựa chọn đầu tiên. Khi nút **Tiếp** biến mất, extension bấm **Kết thúc luyện thi** nếu nút đó có trên trang.

## Giới hạn của bản thử

Trang trong ảnh chưa cho biết cấu trúc HTML. Bản thử dò text câu hỏi, `label`/radio và các nút **Tiếp**, **Kết thúc luyện thi**, **Luyện tất cả**. Nếu trang dùng thành phần tùy biến hoặc nội dung câu bị tách thành nhiều khối, cần tinh chỉnh `content.js` theo DOM thực tế. Nếu không nhận diện được câu hỏi hoặc lựa chọn nào trên trang, extension sẽ dừng.

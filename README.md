# Cloudflare Toolkit

Cloudflare Toolkit là extension Chrome để xem domain và quản lý bản ghi DNS của nhiều tài khoản Cloudflare trong cùng một tab.

## Cài vào Chrome

Cần Chrome 140 trở lên, Node.js 22.12.0 trở lên và pnpm 12.23.0. [Cách cài pnpm](https://pnpm.io/installation)

```sh
git clone https://github.com/HungNth/cloudflare-toolkit.git
cd cloudflare-toolkit
pnpm install --frozen-lockfile
pnpm build
```

1. Nhập `chrome://extensions` vào thanh địa chỉ Chrome rồi bật **Developer mode**.
2. Bấm **Load unpacked** và chọn thư mục `.output/chrome-mv3` trong repo. [Hướng dẫn nạp extension của Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
3. Mở **Cloudflare Toolkit** từ menu Extensions, rồi bấm **Open Cloudflare Toolkit**.

Sau khi build lại, bấm **Reload** trên thẻ Cloudflare Toolkit ở `chrome://extensions` để nạp bản mới.

## Tạo API Token trên Cloudflare

1. Đăng nhập Cloudflare Dashboard. Vào **My Profile → API Tokens → Create Token** để tạo token cho người dùng. [Mở trang API Tokens](https://dash.cloudflare.com/profile/api-tokens)
2. Chọn mẫu **Edit zone DNS** và đặt tên cho token, ví dụ `Cloudflare Toolkit`. Mẫu này có sẵn quyền sửa DNS. Thêm quyền đọc zone để Toolkit liệt kê được domain.

   | Quyền | Dùng để |
   | --- | --- |
   | `Zone → Zone → Read` | Liệt kê domain mà token có quyền truy cập |
   | `Zone → DNS → Edit` | Xem, thêm, sửa và xóa bản ghi DNS. Tài liệu API gọi quyền này là `DNS Write`. |

3. Trong **Zone Resources**, chọn **Include → Specific zone** rồi chọn domain cần quản lý. Thêm các zone khác nếu muốn dùng chung token. Nếu chỉ cần xem bản ghi, chọn `Zone → DNS → Read` cho quyền DNS.
4. Chọn **Continue to summary**, kiểm tra lại quyền và danh sách zone, rồi bấm **Create Token**. Sao chép token để nhập vào Toolkit.

[Hướng dẫn tạo API Token của Cloudflare](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Danh sách quyền API Token](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

> [!IMPORTANT]
> Cloudflare chỉ hiện giá trị token một lần. Hãy lưu token trong trình quản lý mật khẩu và tránh dán vào issue, chat hoặc mã nguồn.

## Thêm kết nối và sửa DNS

1. Lần đầu mở Toolkit, đặt mật khẩu vault dài ít nhất 12 ký tự rồi bấm **Create vault**.
2. Bấm **Add connection**. Điền **Management email** để nhận ra kết nối khi có nhiều token, nhập token vào **Cloudflare API token**, rồi bấm **Save connection**. Email này là nhãn do bạn nhập.
3. Trong **Domains**, chọn domain cần sửa. Bảng này hiện tên tài khoản Cloudflare và email quản lý. Nếu nhiều kết nối cùng truy cập được domain, chọn kết nối muốn dùng.
4. Trong **DNS Records**, bấm **Add record** để thêm, **Edit** để sửa hoặc **Delete** để xóa. Kiểm tra tài khoản, domain và giá trị bản ghi trước khi xác nhận xóa.

Toolkit hiển thị mọi loại bản ghi DNS. Các thao tác thêm, sửa và xóa áp dụng cho `A`, `AAAA`, `CNAME`, `MX` và `TXT`. Trong ô **Name**, nhập tên đầy đủ hoặc dùng `@` cho chính domain đang mở. [Hướng dẫn quản lý bản ghi DNS của Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/)

Khi token hết hạn, vào **Connections → Replace token** để thay token. Nếu vừa đổi quyền hoặc phạm vi zone, bấm **Refresh domains** để tải lại danh sách. **Remove** chỉ gỡ kết nối khỏi Toolkit. Muốn thu hồi token, dùng trang **API Tokens** của Cloudflare.

## Khóa vault

Toolkit mã hóa token trước khi lưu trên máy. Đóng tab Toolkit vẫn giữ vault mở trong phiên Chrome hiện tại. Bấm **Lock vault** để khóa mọi tab Toolkit ngay. Sau khi khởi động lại Chrome, bấm **Unlock vault** và nhập lại mật khẩu.

Nếu quên mật khẩu, chọn **Forgot password? → Clear vault** để xóa kho cục bộ. Sau đó tạo vault mới và thêm lại các kết nối.

## Phát triển và kiểm thử

- `pnpm dev` chạy WXT ở chế độ phát triển cho Chrome.
- `pnpm typecheck` kiểm tra TypeScript.
- `pnpm build` rồi `pnpm test:chrome` chạy kiểm thử trên Chrome với API Cloudflare giả lập. Nếu Chrome nằm ngoài đường dẫn mặc định trên macOS, đặt `TOOLKIT_CHROME_PATH` trỏ tới tệp thực thi của Chrome.

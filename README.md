# Cloudflare Toolkit

Cloudflare Toolkit là extension Chrome để xem domain và quản lý bản ghi DNS của nhiều tài khoản Cloudflare trong cùng một tab.

## Cài vào Chrome

Cần Chrome 140 trở lên.

1. [Tải extension cho Chrome](https://github.com/HungNth/cloudflare-toolkit/releases/latest/download/cloudflare-toolkit-chrome.zip) rồi giải nén.
2. Mở `chrome://extensions` và bật **Developer mode**.
3. Bấm **Load unpacked** rồi chọn thư mục vừa giải nén có chứa `manifest.json`.
4. Bấm biểu tượng **Cloudflare Toolkit** trên thanh công cụ hoặc trong menu Extensions để mở dashboard.

### Build từ mã nguồn

Cần [Node.js](https://nodejs.org/en/download) 22.12.0 trở lên và [pnpm](https://pnpm.io/installation) 12.23.0.

```sh
git clone https://github.com/HungNth/cloudflare-toolkit.git
cd cloudflare-toolkit
pnpm install --frozen-lockfile
pnpm build
```

1. Nhập `chrome://extensions` vào thanh địa chỉ Chrome rồi bật **Developer mode**.
2. Bấm **Load unpacked** và chọn thư mục `.output/chrome-mv3` trong repo. [Hướng dẫn nạp extension của Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
3. Bấm biểu tượng **Cloudflare Toolkit** để mở dashboard.

Sau khi build lại, bấm **Reload** trên thẻ Cloudflare Toolkit ở `chrome://extensions` để nạp bản mới.

### Phát hành bản ZIP

Cập nhật `version` trong `package.json`, rồi push tag khớp phiên bản đó, ví dụ `v0.2.0`. GitHub Actions chạy `pnpm zip` trên commit được gắn tag và đính kèm `cloudflare-toolkit-chrome.zip` vào Release.

## Tạo API Token trên Cloudflare

- **User API Token** phù hợp khi chỉ muốn cấp quyền cho từng domain. Tạo tại **My Profile → API Tokens**. [Mở trang API Tokens](https://dash.cloudflare.com/profile/api-tokens)
- **Account API Token** thuộc một tài khoản Cloudflare. Chọn tài khoản rồi vào **Manage account → Account API tokens**. [Hướng dẫn tạo Account API Token](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)

1. Bấm **Create Token** và đặt tên, ví dụ `Cloudflare Toolkit`. Nếu dùng mẫu **Edit zone DNS**, kiểm tra quyền đọc zone trong phần tóm tắt. Toolkit dùng các quyền sau:

   | Quyền                | Dùng để                                                                       |
   | -------------------- | ----------------------------------------------------------------------------- |
   | `Zone → Zone → Read` | Liệt kê domain mà token có quyền truy cập                                     |
   | `Zone → DNS → Edit`  | Xem, thêm, sửa và xóa bản ghi DNS. Tài liệu API gọi quyền này là `DNS Write`. |

2. Chọn **Specific zone** nếu chỉ cần quyền với các domain cụ thể. Chọn **All zones** trong tài khoản cần quản lý nếu muốn quyền bao phủ cả domain thêm sau này. Nếu chỉ cần xem bản ghi, dùng `Zone → DNS → Read`.
3. Chọn **Continue to summary**, kiểm tra lại quyền và danh sách zone, rồi bấm **Create Token**. Sao chép token để nhập vào Toolkit.

[Hướng dẫn tạo API Token của Cloudflare](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Danh sách quyền API Token](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

> [!IMPORTANT]
> Cloudflare chỉ hiện giá trị token một lần. Hãy lưu token trong trình quản lý mật khẩu và tránh dán vào issue, chat hoặc mã nguồn.

## Thêm kết nối và sửa DNS

1. Lần đầu mở Toolkit, đặt mật khẩu vault dài ít nhất 12 ký tự rồi bấm **Create vault**.
2. Bấm **Add connection**. Điền **Management email** để nhận ra kết nối khi có nhiều token, chọn **Token type**, nhập token rồi bấm **Save connection**. Toolkit tự tải domain theo quyền của token. Email là nhãn do bạn nhập.
3. Trong **Domains**, chọn domain cần sửa. Bảng này hiện tên tài khoản Cloudflare và email quản lý. Nếu nhiều kết nối cùng truy cập được domain, chọn kết nối muốn dùng.
4. Trong **DNS Records**, bấm **Add record** để thêm, **Edit** để sửa hoặc **Delete** để xóa. Kiểm tra tài khoản, domain và giá trị bản ghi trước khi xác nhận xóa.

Toolkit hiển thị mọi loại bản ghi DNS. Các thao tác thêm, sửa và xóa áp dụng cho `A`, `AAAA`, `CNAME`, `MX` và `TXT`. Trong ô **Name**, nhập tên đầy đủ hoặc dùng `@` cho chính domain đang mở. [Hướng dẫn quản lý bản ghi DNS của Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/)

Trong **DNS Records → Import and Export**, chọn **Export** để tải toàn bộ bản ghi của domain xuống file `<domain>.txt`. Chọn **Import DNS records** để tải lên zone file BIND tối đa 256 KiB. Tùy chọn **Proxy imported DNS records** áp dụng cho các bản ghi đủ điều kiện khi file không chỉ định `cf-proxied`. [Định dạng zone file của Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/)

Khi token hết hạn, vào **Connections → Replace token** để thay token. Nếu vừa đổi quyền hoặc phạm vi zone, bấm **Refresh domains** để tải lại danh sách. **Remove** chỉ gỡ kết nối khỏi Toolkit. Muốn thu hồi token, dùng trang **API Tokens** của Cloudflare.

## Thêm domain vào Cloudflare

1. Trong **Domains**, bấm **Add domain**, chọn kết nối **Account API Token** và nhập domain gốc đã sở hữu, ví dụ `example.com`. Nếu kết nối chưa thấy domain nào, sao chép **Account ID** từ Cloudflare Dashboard rồi nhập vào Toolkit. [Cách tìm Account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
2. Bấm **Create zone** để tạo zone kiểu **Full setup**. Tài liệu Cloudflare liệt kê `Zone Edit` hoặc `DNS Edit` cho API tạo zone. [Quyền API tạo zone](https://developers.cloudflare.com/api/resources/zones/methods/create/)
3. Nếu domain đang chạy website hoặc email, vào **Import and Export → Import DNS records** để nhập và kiểm tra bản ghi hiện có trước khi đổi nameserver. Bấm **Copy** bên cạnh từng nameserver rồi dán vào ô tương ứng tại nhà đăng ký. [Nhập bản ghi DNS](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/) · [Hướng dẫn Full setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
4. Mở lại domain và bấm **Refresh domains** để xem Cloudflare đã chuyển trạng thái từ **Pending** sang **Active** chưa.

## Khóa vault

Toolkit mã hóa token trước khi lưu trên máy. Đóng tab Toolkit vẫn giữ vault mở trong phiên Chrome hiện tại. Bấm **Lock vault** để khóa mọi tab Toolkit ngay. Sau khi khởi động lại Chrome, bấm **Unlock vault** và nhập lại mật khẩu.

Nếu quên mật khẩu, chọn **Forgot password? → Clear vault** để xóa kho cục bộ. Sau đó tạo vault mới và thêm lại các kết nối.

## Phát triển và kiểm thử

- `pnpm dev` chạy WXT ở chế độ phát triển cho Chrome.
- `pnpm typecheck` kiểm tra TypeScript.
- `pnpm build` rồi `pnpm test:chrome` chạy kiểm thử trên Chrome với API Cloudflare giả lập. Nếu Chrome nằm ngoài đường dẫn mặc định trên macOS, đặt `TOOLKIT_CHROME_PATH` trỏ tới tệp thực thi của Chrome.

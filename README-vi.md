<div align="center">
  <img src="public/icon/logo.svg" width="88" alt="" />

# Cloudflare Toolkit

[English](README.md) · **Tiếng Việt**

![Chrome 140 trở lên](https://img.shields.io/badge/Chrome-140%2B-1a73e8?logo=googlechrome&logoColor=white)
[![GitHub Releases](https://img.shields.io/badge/GitHub-Releases-24292f?logo=github)](https://github.com/HungNth/cloudflare-toolkit/releases)

</div>

Quản lý domain và bản ghi DNS của nhiều tài khoản Cloudflare trong cùng một tab Chrome. Toolkit lưu API token trong Vault được mã hóa trên máy.

[![Dashboard Domains với trạng thái domain, tài khoản và email quản lý mẫu](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

[Xem bộ ảnh đầy đủ ở kích thước gốc](docs/screenshots/README.md)

## Cài vào Chrome

1. [Tải file ZIP của extension](https://github.com/HungNth/cloudflare-toolkit/releases/latest/download/cloudflare-toolkit-chrome.zip) rồi giải nén. Bạn cũng có thể [build từ mã nguồn](#build-từ-mã-nguồn).
2. Mở `chrome://extensions` và bật **Developer mode**.
3. Bấm **Load unpacked** rồi chọn thư mục vừa giải nén có chứa `manifest.json`.
4. Bấm biểu tượng **Cloudflare Toolkit** trên thanh công cụ hoặc trong menu Extensions để mở dashboard.

## Tạo Vault và thêm kết nối

1. Mở Toolkit, đặt mật khẩu Vault dài ít nhất 12 ký tự rồi bấm **Create vault**. Nếu thấy màn hình **Unlock your vault**, gõ mật khẩu rồi bấm Enter. Để chuyển Vault sang profile này, chọn **Restore from backup** và nhập mật khẩu đã dùng khi xuất file backup.
2. Tạo API token trên Cloudflare với các quyền bên dưới.
3. Trong Toolkit, bấm **Add connection**. Điền **Management email** để nhận ra kết nối, dán API token rồi bấm **Save connection**. Toolkit nhận diện tiền tố `cfat_` là Account API Token và `cfut_` là User API Token. Nếu token có tiền tố khác, chọn **Token type** thủ công.
4. Mở **Domains** và chọn domain cần quản lý. Nếu nhiều kết nối cùng truy cập được domain, chọn kết nối muốn dùng.

### Quyền của API token trên Cloudflare

- **User API Token** có thể giới hạn quyền theo từng domain. Tạo tại **My Profile → API Tokens**. [Mở trang API Tokens](https://dash.cloudflare.com/profile/api-tokens)
- **Account API Token** thuộc một tài khoản Cloudflare. Chọn tài khoản rồi vào **Manage account → Account API tokens**. [Hướng dẫn tạo Account API Token](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)

Bấm **Create Token** và đặt tên, ví dụ `Cloudflare Toolkit`. Nếu dùng mẫu **Edit zone DNS**, kiểm tra quyền **Zone → Zone → Read** trong phần tóm tắt.

| Quyền                | Dùng để                                                                      |
| -------------------- | ---------------------------------------------------------------------------- |
| `Zone → Zone → Read` | Liệt kê domain mà token có quyền truy cập.                                    |
| `Zone → Zone → Edit` | Tạm dừng, bật lại Cloudflare hoặc xóa domain (API gọi quyền này là `Zone Write`). |
| `Zone → DNS → Edit`  | Xem và thay đổi bản ghi DNS. Tài liệu API gọi quyền này là `DNS Write`.        |

Chọn **Specific zone** để giới hạn quyền cho các domain cụ thể hoặc **All zones** để bao gồm các domain thêm sau này trong tài khoản. Nếu chỉ cần xem bản ghi, dùng **Zone → DNS → Read**. Bấm **Continue to summary**, kiểm tra quyền và danh sách zone, rồi bấm **Create Token**. [Hướng dẫn tạo API Token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Danh sách quyền API Token](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

> [!IMPORTANT]
> Cloudflare chỉ hiện giá trị token một lần. Hãy lưu token trong trình quản lý mật khẩu và tránh dán vào issue, chat hoặc mã nguồn.

## Quản lý DNS

[![Bảng DNS Records với bản ghi mẫu và hai trạng thái proxy](docs/screenshots/dns-records.png)](docs/screenshots/dns-records.png)

- **Tìm domain và bản ghi.** Trong **Domains**, xem nhanh trạng thái của từng domain (**Active**, **Pending** hoặc **Paused**), tìm theo tên, sắp xếp hoặc lọc theo tài khoản Cloudflare và email quản lý. Trong **DNS Records**, tìm theo Type, Name hoặc Content.
- **Thêm, sửa hoặc xóa.** Bấm **Add record** phía trên bảng hoặc **Edit** hay **Delete** ở từng hàng để quản lý bản ghi `A`, `AAAA`, `CNAME`, `MX` và `TXT`. Toolkit hiển thị mọi loại bản ghi DNS. Nhập tên đầy đủ hoặc dùng `@` cho chính domain đang mở. Kiểm tra domain, tài khoản và nội dung bản ghi trước khi xác nhận xóa. [Hướng dẫn quản lý bản ghi DNS](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/)
- **Thao tác hàng loạt.** Tích chọn các bản ghi để xóa hoặc chuyển bản ghi đủ điều kiện sang **Proxied** hay **DNS only**. Khi đang tìm kiếm, checkbox ở đầu bảng chọn các bản ghi khớp.
- **Nhập hoặc xuất zone file.** Vào **Import and Export → Export** để tải toàn bộ bản ghi của domain xuống file `<domain>.txt`. Chức năng nhập nhận zone file BIND tối đa 256 KiB và cho phép bật/tắt **Proxy imported DNS records** giữa **Proxied** và **DNS only**. Với bản ghi đủ điều kiện, tag `cf-proxied` trong file được ưu tiên trước tùy chọn này. [Định dạng zone file của Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/)

Bấm **Refresh domain** để tải lại trạng thái và bản ghi DNS của domain đang mở.

Mở menu **Domain actions** (`⋯`) cạnh **Refresh domain** để tạm dừng hoặc bật lại Cloudflare. Khi ở trạng thái **Paused**, lưu lượng web đi thẳng tới máy chủ gốc trong khi Cloudflare vẫn phục vụ DNS. Để xóa domain khỏi tài khoản Cloudflare, chọn **Remove from Cloudflare**. Bạn có thể xuất bản ghi DNS trước khi nhập tên domain để xác nhận xóa. Nếu nameserver ở nhà đăng ký vẫn trỏ về Cloudflare, domain có thể ngừng phân giải DNS.

## Thêm domain vào Cloudflare

1. Trong **Domains**, bấm **Add domain**, chọn kết nối **Account API Token** rồi nhập domain gốc đã sở hữu, ví dụ `example.com`. Nếu kết nối chưa thấy domain nào, sao chép **Account ID** từ Cloudflare Dashboard rồi nhập vào Toolkit. [Cách tìm Account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
2. Bấm **Create zone** để tạo zone kiểu **Full setup**. Cloudflare liệt kê Zone Edit hoặc DNS Edit cho API tạo zone. [Quyền API tạo zone](https://developers.cloudflare.com/api/resources/zones/methods/create/)
3. Nếu domain đang chạy website hoặc email, nhập và kiểm tra bản ghi DNS hiện có trước khi đổi nameserver. Sao chép từng nameserver trong **Domain status** rồi dán vào ô tương ứng tại nhà đăng ký. [Hướng dẫn Full setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
4. Bấm **Refresh domain** để xem Cloudflare đã chuyển trạng thái từ **Pending** sang **Active** chưa.

## Kết nối, giao diện và backup

- **Kết nối.** Khi token hết hạn, vào **Connections → Replace token** để thay. Sau khi đổi quyền hoặc phạm vi zone, bấm **Refresh domains**. **Remove** gỡ kết nối đã lưu trên Toolkit. Để thu hồi token, dùng trang **API Tokens** của Cloudflare.
- **Giao diện.** Chọn **System**, **Dark** hoặc **Light** trong **Settings** hoặc menu **Theme** ở đầu trang. Mặc định là **System**, tự đổi theo giao diện của máy.
- **Mật khẩu Vault.** Bấm **Lock vault** để khóa mọi tab Toolkit. Đóng tab vẫn giữ Vault mở trong phiên Chrome hiện tại. Để đổi mật khẩu, vào **Settings → Change vault password** và nhập mật khẩu hiện tại trước.
- **Backup Toolkit.** Xuất file từ **Settings** và xác nhận mật khẩu Vault để lưu bản sao mã hóa của các kết nối và tùy chọn. Khi khôi phục vào Vault đang dùng, nhập mật khẩu của file để xem trước và mật khẩu Vault hiện tại để xác nhận thay thế. File backup cũ vẫn dùng mật khẩu tại thời điểm xuất.

Nếu quên mật khẩu, chọn **Forgot password? → Clear vault** để xóa kho cục bộ. Sau đó tạo Vault mới và thêm lại các kết nối.

## Phát triển và phát hành

### Build từ mã nguồn

Cần [Node.js](https://nodejs.org/en/download) 22.12.0 trở lên và [pnpm](https://pnpm.io/installation) 12.23.0.

```sh
git clone https://github.com/HungNth/cloudflare-toolkit.git
cd cloudflare-toolkit
pnpm install --frozen-lockfile
pnpm build
```

Mở `chrome://extensions`, bấm **Load unpacked** và chọn thư mục `.output/chrome-mv3`. Sau khi build lại, bấm **Reload** trên thẻ Cloudflare Toolkit. [Hướng dẫn nạp extension của Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Kiểm thử và đóng gói

- `pnpm dev` chạy WXT ở chế độ phát triển cho Chrome.
- `pnpm typecheck` kiểm tra TypeScript. Chạy `pnpm build` rồi `pnpm test:chrome` để kiểm thử extension trên Chrome với API Cloudflare giả lập. Đặt `TOOLKIT_CHROME_PATH` trỏ đến tệp thực thi Chrome nếu khác đường dẫn macOS mặc định của bộ kiểm thử.
- `pnpm zip` đóng gói extension. Để phát hành file ZIP trên GitHub, cập nhật `version` trong `package.json` rồi push tag khớp phiên bản, ví dụ `v0.2.0`. GitHub Actions build từ tag đó và đính kèm `cloudflare-toolkit-chrome.zip` vào Release.

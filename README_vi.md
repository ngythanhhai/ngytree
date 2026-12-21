# NgyTree

Ứng dụng desktop để làm việc với coding agent: nhiều repo trong một cửa sổ, mỗi repo có cây file, editor và diff, terminal, và timeline chat của Claude Code. Viết bằng Tauri v2 (backend Rust, frontend React).

English version: [README.md](README.md)

## Yêu cầu

- macOS 10.15 trở lên (nền tảng chính; Windows và Linux chưa được thử)
- Xcode command line tools: `xcode-select --install`
- Rust qua [rustup](https://rustup.rs) (1.85 trở lên, vì edition 2024)
- Node.js (LTS hiện tại trở lên) và pnpm 10.x
- Git 2.5 trở lên

Chi tiết hơn trong [docs/knowledge/system.md](docs/knowledge/system.md).

## Chạy khi phát triển

```sh
pnpm --dir apps install
pnpm --dir apps tauri dev
```

## Build app

```sh
./scripts/build.sh
```

Trên macOS script build ra app universal (Apple silicon và Intel) cùng file `.dmg`. Lần đầu mất vài phút.

| Kết quả | Đường dẫn |
|---|---|
| App | `target/universal-apple-darwin/release/bundle/macos/NgyTree.app` |
| File dmg | `target/universal-apple-darwin/release/bundle/dmg/NgyTree_<version>_universal.dmg` |

`<version>` là version trong `Cargo.toml` ở thư mục gốc (ví dụ `NgyTree_1.0.0_universal.dmg`).

Trên hệ điều hành khác, script chạy `tauri build` mặc định; bundle nằm ở `target/release/bundle/`.

## Cài đặt

Mở file `.dmg`, kéo `NgyTree.app` vào thư mục `Applications`. App sau khi cài nằm ở:

```text
/Applications/NgyTree.app
```

App bên trong file `.dmg` của bản phát hành đã được ký và notarize, nên mở được mà không có cảnh báo. App bạn tự build sẽ không được ký, trừ khi bạn đặt các biến ở mục dưới. Nếu macOS không cho mở bản chưa ký khi bạn copy từ máy khác hoặc tải về, gỡ cờ quarantine một lần:

```sh
xattr -dr com.apple.quarantine /Applications/NgyTree.app
```

File `.dmg` build ngay trên máy của bạn thường mở được mà không cần bước này.

## Giữ quyền truy cập thư mục giữa các lần build

App build không có signing identity sẽ mang danh tính mới sau mỗi lần build, nên macOS quên là bạn đã cho nó mở Documents, Desktop hay Downloads và hỏi lại. Ký bằng chứng chỉ tự ký thì macOS chỉ hỏi một lần. Cách này không cần tài khoản Apple Developer, nhưng app vẫn chỉ dùng được trên máy của bạn.

Tạo chứng chỉ một lần: Keychain Access, menu Certificate Assistant, Create a Certificate. Name `NgyTree Dev`, Identity Type `Self Signed Root`, Certificate Type `Code Signing`, tick Let me override defaults và đặt Validity Period là 3650 ngày (mặc định chỉ một năm, mà đổi chứng chỉ mới thì phải cho phép lại mọi thư mục). Chứng chỉ Code Signing tự ký nào bạn đã có cũng dùng được. Sau đó build với tên của nó:

```sh
APPLE_SIGNING_IDENTITY="NgyTree Dev" ./scripts/build.sh
```

Script ký app và file `.dmg` nhưng không bao giờ notarize. Cài lại app từ file `.dmg` mới. Lần đầu chuyển từ bản không ký sang, hoặc khi đổi sang chứng chỉ khác, xoá các quyền cũ rồi cho phép lại một lần:

```sh
tccutil reset All dev.ngyth.ngytree
```

## Ký và notarize bản phát hành

Bạn cần tài khoản Apple Developer, chứng chỉ **Developer ID Application** trong Keychain và một app-specific password. Đặt các biến sau rồi chạy `./scripts/build.sh`:

```sh
export APPLE_SIGNING_IDENTITY="Developer ID Application: <Tên> (<TEAM_ID>)"
export APPLE_ID="<apple id>"
export APPLE_PASSWORD="<app-specific password>"
export APPLE_TEAM_ID="<TEAM_ID>"
```

Script dừng sớm nếu identity là chứng chỉ Developer ID mà thiếu một trong ba biến còn lại. Có thể thay ba biến đó bằng App Store Connect API key (`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`). Sau đó Tauri ký app với hardened runtime, gửi Apple notarize và gắn ticket vào `.app`. File `.dmg` chứa nó được ký; Tauri có notarize luôn `.dmg` hay không thì chưa được xác nhận. Kiểm tra kết quả trên app, và chạy lệnh cuối trên cả `.dmg` khi bạn đã build một bản phát hành thật:

```sh
codesign --verify --deep --strict --verbose=2 \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
spctl --assess --type execute --verbose \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
xcrun stapler validate \
  target/universal-apple-darwin/release/bundle/macos/NgyTree.app
```

## Kiểm tra trước khi push

```sh
./scripts/check.sh
```

Chạy typecheck, build và test của frontend, rồi Rust fmt, clippy và test.

## Giấy phép

NgyTree là source-available theo [Functional Source License 1.1, MIT Future License](LICENSE) (FSL-1.1-MIT). Bạn được đọc, chạy, sửa và chia sẻ cho mọi mục đích, trừ Competing Use: đem nó, hoặc thứ gần giống nó, bán thành sản phẩm hay dịch vụ thương mại. Mỗi phiên bản tự chuyển thành MIT thuần sau hai năm kể từ ngày phát hành.

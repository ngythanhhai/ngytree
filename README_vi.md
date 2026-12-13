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

App chưa được ký và notarize. Nếu macOS không cho mở app khi bạn copy `.dmg` từ máy khác hoặc tải về, gỡ cờ quarantine một lần:

```sh
xattr -dr com.apple.quarantine /Applications/NgyTree.app
```

File `.dmg` build ngay trên máy của bạn thường mở được mà không cần bước này.

## Kiểm tra trước khi push

```sh
./scripts/check.sh
```

Chạy typecheck, build và test của frontend, rồi Rust fmt, clippy và test.

## Giấy phép

NgyTree là source-available theo [Functional Source License 1.1, MIT Future License](LICENSE) (FSL-1.1-MIT). Bạn được đọc, chạy, sửa và chia sẻ cho mọi mục đích, trừ Competing Use: đem nó, hoặc thứ gần giống nó, bán thành sản phẩm hay dịch vụ thương mại. Mỗi phiên bản tự chuyển thành MIT thuần sau hai năm kể từ ngày phát hành.

# Hướng dẫn cho các đội thi

Những điều cần làm và cần biết trước khi thi. Gặp sự cố, báo ngay Ban tổ chức (BTC).

## 1. Mạng (DHCP)

- Cắm dây mạng của BTC. Máy tự nhận IP dạng `172.26.x.x`.
- Mạng thi **không có Internet** và **không có gateway**. Đây là chủ ý, không phải lỗi.
- Không đặt IP tĩnh. Không dùng Wi-Fi, 4G hay mạng nào khác trong lúc thi. Tắt VPN và proxy.
- Chưa nhận được IP? Rút dây ra cắm lại, hoặc chạy `ipconfig /release` rồi `ipconfig /renew`.

## 2. DNS

- Giữ DNS tự động (máy nhận `172.26.0.1` từ DHCP). Không tự đặt `8.8.8.8` hay `1.1.1.1`: tên của hệ thống chỉ máy chủ DNS của BTC mới trả lời được.
- Kiểm tra: `nslookup procon26.vku.edu` phải trả về `172.26.0.1`.

## 3. Địa chỉ hệ thống

- Trang web: [https://procon26.vku.edu](https://procon26.vku.edu)
- API của game: `https://procon26.vku.edu/api/...`. Tài liệu: [/docs](/docs), và [/docs.json](/docs.json) (OpenAPI).
- Xác thực API: header `Authorization: Bearer <token>`. Đăng nhập trang web, rồi bấm nút chìa khóa trên thanh trên cùng để copy token (token có hạn 7 ngày). Không chia sẻ token cho đội khác.

## 4. Chứng chỉ HTTPS

Hệ thống dùng **chứng chỉ tự ký**, nên trình duyệt sẽ cảnh báo "Kết nối không riêng tư". Bấm **Nâng cao → Tiếp tục truy cập** là vào được.

Muốn hết cảnh báo (không bắt buộc): tải [procon26-ca.crt](http://procon26.vku.edu/procon26-ca.crt), rồi chạy với quyền Administrator:

```
certutil -addstore -f Root procon26-ca.crt
```

Chương trình (bot) gọi API cũng phải xử lý chứng chỉ này. Chọn một trong hai cách:

```
curl --cacert procon26-ca.crt https://procon26.vku.edu/api/...
curl -k https://procon26.vku.edu/api/...
```

```python
requests.get(url, headers=h, verify="procon26-ca.crt")   # hoặc verify=False
```

## 5. Đồng bộ giờ

Đồng hồ máy phải khớp với máy chủ. Lệch vài giờ thì HTTPS báo lỗi ngày giờ, vì chứng chỉ chỉ có hạn 12 giờ và được gia hạn liên tục. Đặt máy chủ giờ (time server) trỏ về máy chủ của BTC:

- **Windows:** tải và chạy [timesync.cmd](/timesync.cmd). Nếu SmartScreen hiện ra, bấm More info → Run anyway, rồi cho phép quyền Administrator. Script in ra độ lệch, kết quả phải gần `0s`.
- **Windows (làm tay):** Control Panel → Date and Time → Internet Time → Change settings → Server: `procon26.vku.edu` → Update now.
- **Linux:** đặt `NTP=procon26.vku.edu` trong `/etc/systemd/timesyncd.conf`, rồi chạy `sudo systemctl restart systemd-timesyncd`.
- **macOS:** `sudo systemsetup -setnetworktimeserver procon26.vku.edu`
- Kiểm tra trên web: bấm nút đồng hồ trên thanh trên cùng. Đồng hồ ở trang Trận đấu là giờ máy chủ (GMT+7) và chuyển màu cam khi máy bạn lệch từ 2 giây trở lên.

## 6. Lưu ý khi thi

- Mỗi ngày chỉ tính **lần nộp hợp lệ cuối cùng**.
- Đồng hồ đếm ngược trong trận theo giờ máy chủ, không theo giờ máy bạn.
- API giới hạn tần suất gọi. Khi nhận mã `429`, chờ theo header `Retry-After` rồi gọi lại, đừng gọi dồn liên tục.

## 7. Kiểm tra nhanh khi có sự cố

1. `ipconfig`: có IP `172.26.x.x` không?
2. `nslookup procon26.vku.edu`: có trả về `172.26.0.1` không?
3. Giờ máy: chạy lại `timesync.cmd`.
4. Vẫn lỗi: báo BTC kèm ảnh chụp màn hình.

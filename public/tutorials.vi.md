# Hướng dẫn cho các đội thi

Những điều cần làm và cần biết trước khi thi. Gặp sự cố, báo ngay Ban tổ chức (BTC).

## 1. Mạng (DHCP)

- Cắm dây mạng của BTC. Máy tự nhận IP dạng `172.26.x.x`.
- Mạng thi **không có Internet** và **không có gateway**. Đây là chủ ý, không phải lỗi.
- Không đặt IP tĩnh. Không dùng Wi-Fi, 4G hay mạng nào khác trong lúc thi. Tắt VPN và proxy.
- Chưa nhận được IP? Rút dây ra cắm lại, hoặc:
  - Windows: `ipconfig /release` rồi `ipconfig /renew`
  - Linux: `sudo nmcli networking off && sudo nmcli networking on`

## 2. DNS

- Giữ DNS tự động (máy nhận `172.26.0.1` từ DHCP). Không tự đặt `8.8.8.8` hay `1.1.1.1`: tên của hệ thống chỉ máy chủ DNS của BTC mới trả lời được.
- Kiểm tra, kết quả phải là `172.26.0.1`:
  - Windows: `nslookup procon26.vku.edu`
  - Linux: `getent hosts procon26.vku.edu` (hoặc `resolvectl query procon26.vku.edu`)

## 3. Địa chỉ hệ thống

- Trang web: [https://procon26.vku.edu](https://procon26.vku.edu)
- API của game: `https://procon26.vku.edu/api/...`. Tài liệu: [/docs](/docs), và [/docs.json](/docs.json) (OpenAPI).
- Xác thực API: header `Authorization: Bearer <token>`. Đăng nhập trang web, rồi bấm nút chìa khóa trên thanh trên cùng để copy token (token có hạn 7 ngày). Không chia sẻ token cho đội khác.

## 4. Chứng chỉ HTTPS

Hệ thống dùng **chứng chỉ tự ký**, nên trình duyệt sẽ cảnh báo "Kết nối không riêng tư". Bấm **Nâng cao → Tiếp tục truy cập** là vào được.

Muốn hết cảnh báo (không bắt buộc): tải [procon26-ca.crt](http://procon26.vku.edu/procon26-ca.crt), rồi cài như sau.

- **Windows** (chạy với quyền Administrator; dùng cho Chrome, Edge, Firefox):

```bat
certutil -addstore -f Root procon26-ca.crt
```

- **Linux** (Ubuntu/Debian; dùng cho curl và hệ thống):

```bash
curl -o procon26-ca.crt http://procon26.vku.edu/procon26-ca.crt
sudo cp procon26-ca.crt /usr/local/share/ca-certificates/
sudo update-ca-certificates
```

- **Linux, Chrome/Chromium:** `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n procon26 -i procon26-ca.crt` (cần gói `libnss3-tools`). **Firefox:** Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import.

Chương trình (bot) gọi API cũng phải xử lý chứng chỉ này. Chọn một trong hai cách:

```bash
curl --cacert procon26-ca.crt https://procon26.vku.edu/api/...
curl -k https://procon26.vku.edu/api/...
```

```python
requests.get(url, headers=h, verify="procon26-ca.crt")   # hoặc verify=False
```

Python `requests` không dùng kho chứng chỉ của hệ thống, nên vẫn cần `verify=...` kể cả khi đã cài chứng chỉ.

## 5. Đồng bộ giờ

Đồng hồ máy phải khớp với máy chủ. Lệch vài giờ thì HTTPS báo lỗi ngày giờ, vì chứng chỉ chỉ có hạn 12 giờ và được gia hạn liên tục. Đặt máy chủ giờ (time server) trỏ về máy chủ của BTC:

- **Windows:** tải và chạy [timesync.cmd](/timesync.cmd). Nếu SmartScreen hiện ra, bấm More info → Run anyway, rồi cho phép quyền Administrator. Script in ra độ lệch, kết quả phải gần `0s`.
- **Windows (làm tay):** Control Panel → Date and Time → Internet Time → Change settings → Server: `procon26.vku.edu` → Update now.
- **Linux:** dùng script [timesync.sh](/timesync.sh). Script hỗ trợ cả chrony và systemd-timesyncd:

```bash
curl -kO https://procon26.vku.edu/timesync.sh
sudo sh timesync.sh
```

- **Linux (làm tay, systemd-timesyncd):** đặt `NTP=procon26.vku.edu` trong `/etc/systemd/timesyncd.conf`, chạy `sudo systemctl restart systemd-timesyncd`, rồi kiểm tra bằng `timedatectl timesync-status`. Nếu máy dùng **chrony**: thêm dòng `server procon26.vku.edu iburst prefer` vào `/etc/chrony/chrony.conf`, chạy `sudo systemctl restart chrony && sudo chronyc makestep`.
- **macOS:** `sudo systemsetup -setnetworktimeserver procon26.vku.edu`
- Kiểm tra trên web: bấm nút đồng hồ trên thanh trên cùng, thông báo hiện `Ping x ms. Time y ms`, trong đó `Time` là độ lệch so với máy chủ:
  - màu **xanh**: dưới 1000 ms, ổn;
  - màu **vàng**: từ 1000 đến 2000 ms, nên đồng bộ lại;
  - màu **đỏ**: trên 2000 ms, phải đồng bộ lại.

  Đồng hồ ở trang Trận đấu là giờ máy chủ (GMT+7) và đổi màu theo cùng các mức này.

## 6. Lưu ý khi thi

- Mỗi ngày chỉ tính **lần nộp hợp lệ cuối cùng**.
- Đồng hồ đếm ngược trong trận theo giờ máy chủ, không theo giờ máy bạn.
- API giới hạn tần suất gọi. Khi nhận mã `429`, chờ theo header `Retry-After` rồi gọi lại, đừng gọi dồn liên tục.

## 7. Kiểm tra nhanh khi có sự cố

1. Có IP `172.26.x.x` không? Windows: `ipconfig`. Linux: `ip -4 addr`.
2. Tên `procon26.vku.edu` có trả về `172.26.0.1` không? (xem mục 2)
3. Giờ máy: chạy lại `timesync.cmd` (Windows) hoặc `sudo sh timesync.sh` (Linux).
4. Vẫn lỗi: báo BTC kèm ảnh chụp màn hình.

# Guide for teams

What to do and know before the contest. If anything goes wrong, tell the organisers right away.

## 1. Network (DHCP)

- Plug in the organisers' network cable. Your machine gets an IP like `172.26.x.x` automatically.
- The contest network has **no internet** and **no gateway**. This is intended, not a fault.
- Do not set a static IP. Do not use Wi-Fi, 4G or any other network during the contest. Turn off VPNs and proxies.
- No IP? Unplug and replug the cable, or:
  - Windows: `ipconfig /release` then `ipconfig /renew`
  - Linux: `sudo nmcli networking off && sudo nmcli networking on`

## 2. DNS

- Keep DNS automatic (you get `172.26.0.1` from DHCP). Do not set `8.8.8.8` or `1.1.1.1`: only the organisers' DNS server answers for the system's name.
- Check; the answer must be `172.26.0.1`:
  - Windows: `nslookup procon26.vku.edu`
  - Linux: `getent hosts procon26.vku.edu` (or `resolvectl query procon26.vku.edu`)

## 3. Addresses

- Website: [https://procon26.vku.edu](https://procon26.vku.edu)
- Game API: `https://procon26.vku.edu/api/...`. Docs: [/docs](/docs), and [/docs.json](/docs.json) (OpenAPI).
- API auth: header `Authorization: Bearer <token>`. Sign in to the website, then click the key button in the top bar to copy your token (valid 7 days). Do not share it with other teams.

## 4. HTTPS certificate

The system uses a **self-signed certificate**, so browsers warn "Your connection is not private". Click **Advanced → Proceed** to continue.

To remove the warning (optional): download [procon26-ca.crt](http://procon26.vku.edu/procon26-ca.crt), then install it as follows.

- **Windows** (as Administrator; covers Chrome, Edge, Firefox):

```bat
certutil -addstore -f Root procon26-ca.crt
```

- **Linux** (Ubuntu/Debian; covers curl and the system):

```bash
curl -o procon26-ca.crt http://procon26.vku.edu/procon26-ca.crt
sudo cp procon26-ca.crt /usr/local/share/ca-certificates/
sudo update-ca-certificates
```

- **Linux, Chrome/Chromium:** `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n procon26 -i procon26-ca.crt` (needs the `libnss3-tools` package). **Firefox:** Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import.

Programs (bots) that call the API must handle this certificate too. Pick one of these:

```bash
curl --cacert procon26-ca.crt https://procon26.vku.edu/api/...
curl -k https://procon26.vku.edu/api/...
```

```python
requests.get(url, headers=h, verify="procon26-ca.crt")   # or verify=False
```

Python `requests` does not use the system certificate store, so it still needs `verify=...` even after you install the certificate.

## 5. Time sync

Your clock must match the server. If it is hours off, HTTPS fails with a date error, because the certificate is only valid for 12 hours and is renewed continuously. Point your machine's time server at the organisers' server:

- **Windows:** download and run [timesync.cmd](/timesync.cmd). If SmartScreen appears, click More info → Run anyway, then allow Administrator rights. The script prints the offset, which should be close to `0s`.
- **Windows (by hand):** Control Panel → Date and Time → Internet Time → Change settings → Server: `procon26.vku.edu` → Update now.
- **Linux:** use the script [timesync.sh](/timesync.sh). It handles both chrony and systemd-timesyncd:

```bash
curl -kO https://procon26.vku.edu/timesync.sh
sudo sh timesync.sh
```

- **Linux (by hand, systemd-timesyncd):** set `NTP=procon26.vku.edu` in `/etc/systemd/timesyncd.conf`, run `sudo systemctl restart systemd-timesyncd`, then check with `timedatectl timesync-status`. If the machine uses **chrony**: add the line `server procon26.vku.edu iburst prefer` to `/etc/chrony/chrony.conf`, then run `sudo systemctl restart chrony && sudo chronyc makestep`.
- **macOS:** `sudo systemsetup -setnetworktimeserver procon26.vku.edu`
- Check on the website: click the clock button in the top bar. It shows `Ping x ms. Time y ms`, where `Time` is your offset from the server:
  - **green**: under 1000 ms, fine;
  - **yellow**: 1000 to 2000 ms, sync again soon;
  - **red**: over 2000 ms, sync again now.

  The clock on the matches page shows server time (GMT+7) and uses the same colours.

## 6. During the contest

- Only the **last valid submission** of each day counts.
- In-match countdowns follow the server's clock, not yours.
- The API is rate-limited. On a `429`, wait for the `Retry-After` header before calling again; do not retry in a tight loop.

## 7. Quick checks when something fails

1. Do you have a `172.26.x.x` IP? Windows: `ipconfig`. Linux: `ip -4 addr`.
2. Does `procon26.vku.edu` return `172.26.0.1`? (see section 2)
3. Clock: run `timesync.cmd` (Windows) or `sudo sh timesync.sh` (Linux) again.
4. Still failing: tell the organisers and include a screenshot.

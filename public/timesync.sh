#!/bin/sh
# Procon26: point this Linux machine's clock at the contest server and sync now.
#   sudo sh timesync.sh                 use procon26.vku.edu
#   sudo sh timesync.sh 172.26.0.1      use another time server (name or IP)
#   sudo sh timesync.sh undo            remove this setting again
# Works with chrony (if running) or systemd-timesyncd (Ubuntu's default).
set -u
SERVER=${1:-procon26.vku.edu}
MARK="# procon26-timesync"
SYNCED=no

if [ "$(id -u)" != 0 ]; then
  echo "Run as root: sudo sh $0 ${1:-}"
  exit 1
fi

chrony_conf() {
  for f in /etc/chrony/chrony.conf /etc/chrony.conf; do
    [ -f "$f" ] && { echo "$f"; return; }
  done
}

if systemctl is-active --quiet chrony || systemctl is-active --quiet chronyd; then
  SVC=chrony
  systemctl is-active --quiet chrony || SVC=chronyd
  CONF=$(chrony_conf)
  [ -n "$CONF" ] || { echo "FAILED: chrony config not found."; exit 1; }
  sed -i "/$MARK\$/d" "$CONF"
  if [ "$SERVER" = "undo" ]; then
    systemctl restart "$SVC"
    echo "Removed. chrony uses its own servers again."
    exit 0
  fi
  echo "Time server: $SERVER (chrony)"
  echo "server $SERVER iburst prefer $MARK" >> "$CONF"
  systemctl restart "$SVC"
  # Step the clock at once instead of slewing it slowly.
  i=0
  until chronyc -a makestep >/dev/null 2>&1 && chronyc sources 2>/dev/null | grep -q '^\^\*'; do
    i=$((i + 1))
    [ $i -ge 10 ] && break
    sleep 2
  done
  chronyc sources
  chronyc tracking | grep -E 'Reference|System time'
  # "^*" = the source chrony is synced to; compare by IP (-n: no reverse lookup).
  IP=$(getent hosts "$SERVER" | awk '{print $1; exit}')
  [ -n "$IP" ] && chronyc -n sources 2>/dev/null | grep '^\^\*' | grep -qF " $IP " && SYNCED=yes
elif [ -x /lib/systemd/systemd-timesyncd ] || [ -x /usr/lib/systemd/systemd-timesyncd ]; then
  DROP=/etc/systemd/timesyncd.conf.d/procon26.conf
  if [ "$SERVER" = "undo" ]; then
    rm -f "$DROP"
    systemctl restart systemd-timesyncd
    echo "Removed. systemd-timesyncd uses its default servers again."
    exit 0
  fi
  echo "Time server: $SERVER (systemd-timesyncd)"
  mkdir -p /etc/systemd/timesyncd.conf.d
  printf '[Time]\nNTP=%s\nFallbackNTP=\nPollIntervalMaxSec=900\n' "$SERVER" > "$DROP"
  timedatectl set-ntp true
  systemctl restart systemd-timesyncd
  i=0
  until timedatectl show -p NTPSynchronized --value 2>/dev/null | grep -q yes; do
    i=$((i + 1))
    [ $i -ge 15 ] && break
    sleep 2
  done
  timedatectl timesync-status 2>/dev/null | grep -E 'Server|Offset' || timedatectl
  timedatectl show -p NTPSynchronized --value 2>/dev/null | grep -q yes && SYNCED=yes
else
  echo "FAILED: neither chrony nor systemd-timesyncd is installed."
  echo "Ask the organisers for help."
  exit 1
fi

if [ "$SYNCED" = yes ]; then
  echo "OK: synced with $SERVER."
else
  echo "Not synced yet. Check that 'getent hosts $SERVER' answers, then run this again."
fi

#!/bin/sh
# Проверяем только компоненты запуска. Сборка из исходников требует отдельного SDK.
set -eu
action=check
server=0
json=0
for option do
  case "$option" in
    --check) action=check ;;
    --install) action=install ;;
    --server) server=1 ;;
    --json) json=1 ;;
    *) echo 'Usage: dependencies.sh [--check | --install] [--server]' >&2; exit 2 ;;
  esac
done

manager=unknown
for tool in apt-get dnf pacman zypper; do
  if command -v "$tool" >/dev/null; then manager=$tool; break; fi
done
case "$manager" in
  apt-get) ssl=libssl3; gtk=libgtk-3-0; webkit=libwebkit2gtk-4.1-0; ssh=openssh-client; sftp=openssh-sftp-server ;;
  dnf) ssl=openssl-libs; gtk=gtk3; webkit=webkit2gtk4.1; ssh=openssh-clients; sftp=openssh-server ;;
  pacman) ssl=openssl; gtk=gtk3; webkit=webkit2gtk-4.1; ssh=openssh; sftp=openssh ;;
  zypper) ssl=libopenssl3; gtk=libgtk-3-0; webkit=libwebkit2gtk-4_1-0; ssh=openssh-clients; sftp=openssh-server ;;
  *) ssl=openssl; gtk=gtk3; webkit=webkit2gtk-4.1; ssh=openssh-client; sftp=openssh-server ;;
esac
test_sftp() {
  for path in /usr/lib/openssh/sftp-server /usr/lib/ssh/sftp-server /usr/libexec/openssh/sftp-server /usr/libexec/sftp-server /usr/lib64/ssh/sftp-server; do
    if [ -x "$path" ]; then return 0; fi
  done
  grep -Eqs '^[[:space:]]*Subsystem[[:space:]]+sftp[[:space:]]+internal-sftp([[:space:]]|$)' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf
}
test_lib() {
  for ld in /sbin/ldconfig /usr/sbin/ldconfig; do
    if [ -x "$ld" ] && "$ld" -p 2>/dev/null | grep -Fq "$1 "; then return 0; fi
  done
  for path in /usr/lib*/"$1" /usr/lib/*/"$1" /lib*/"$1" /lib/*/"$1"; do
    if [ -e "$path" ]; then return 0; fi
  done
  return 1
}
report() {
  name=$1; package=$2; optional=$3; shift 3
  if "$@" >/dev/null 2>&1; then found=true; else found=false; missing="$missing $package"; fi
  if [ "$json" -eq 1 ]; then
    printf '%s{"name":"%s","package":"%s","installed":%s,"optional":%s}' "$comma" "$name" "$package" "$found" "$optional"
    comma=,
  else
    printf '%s (%s) installed=%s optional=%s\n' "$name" "$package" "$found" "$optional"
  fi
}
probe() {
  missing=''; comma=''
  if [ "$json" -eq 1 ]; then printf '['; fi
  if [ "$server" -eq 1 ]; then
    report 'OpenSSH SFTP' "$sftp" false test_sftp
  else
    report 'GTK 3' "$gtk" false test_lib libgtk-3.so.0
    report 'WebKitGTK 4.1' "$webkit" false test_lib libwebkit2gtk-4.1.so.0
    report 'OpenSSL 3' "$ssl" false test_lib libssl.so.3
    report 'OpenSSH Client' "$ssh" true ssh -V
  fi
  if [ "$json" -eq 1 ]; then printf ']\n'; fi
}
elevate() {
  if [ "$(id -u)" -eq 0 ]; then "$@"
  elif [ -t 0 ] && command -v sudo >/dev/null; then sudo "$@"
  elif command -v pkexec >/dev/null; then pkexec "$@"
  else echo 'Run the installation from a terminal with sudo or install polkit.' >&2; return 1; fi
}
if [ "$action" = install ]; then
  probe >/dev/null
  if [ -n "$missing" ]; then
    # Список пакетов формируется только из констант выше.
    case "$manager" in
      apt-get) elevate apt-get update >&2; elevate apt-get install -y --no-install-recommends $missing >&2 ;;
      dnf) elevate dnf install -y $missing >&2 ;;
      pacman) elevate pacman -S --needed --noconfirm $missing >&2 ;;
      zypper) elevate zypper --non-interactive install $missing >&2 ;;
      *) echo "Unsupported package manager. Install manually:$missing" >&2; exit 1 ;;
    esac
  fi
fi
probe
if [ "$json" -eq 0 ] && [ -n "$missing" ]; then
  echo "Missing:$missing" >&2
  exit 1
fi

#!/bin/sh
# Запуск только в свежем одноразовом контейнере с openssh-server и SFTP.
set -eu
test -f /.dockerenv
test "$(id -u)" = 0
test ! -e /root/.ssh/config
test ! -e /home/memfixture
useradd -m -s /bin/sh memfixture
install -m 700 -d /root/.ssh /home/memfixture/.ssh
mkdir -p /run/sshd
ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/fixture
# Одноразовые данные существуют только внутри изолированного контейнера.
umask 077
openssl rand -hex 24 > /root/.ssh/fixture-password
printf 'memfixture:%s\n' "$(cat /root/.ssh/fixture-password)" | chpasswd
openssl rand -hex 24 > /root/.ssh/fixture-passphrase
ssh-keygen -q -t ed25519 -N "$(cat /root/.ssh/fixture-passphrase)" -f /root/.ssh/encrypted
cat /root/.ssh/fixture.pub /root/.ssh/encrypted.pub > /home/memfixture/.ssh/authorized_keys
cd /home/memfixture
mkdir -p .codex/memories .codex/memories_v2 .grok/memory-v2/global/topics
for doc in .codex/memories/MEMORY.md .codex/memories_v2/memory_summary.md .grok/memory-v2/global/topics/first.md
do
  printf '\357\273\277# Demo\r\n' > "$doc"
done
mkdir -p .claude/projects/demo/memory
printf '# Claude\n' > .claude/projects/demo/memory/note.md
printf 'private\n' > .claude/projects/demo/ignored.md
ln -s /home/memfixture/.claude/projects/demo/ignored.md .grok/memory-v2/global/topics/linked.md
chown -R memfixture:memfixture .ssh .codex .grok .claude
ssh-keygen -A
printf '[127.0.0.1]:2222 ' > /root/.ssh/known_hosts
cat /etc/ssh/ssh_host_ed25519_key.pub >> /root/.ssh/known_hosts
cat > /root/.ssh/config <<'EOF'
Host mem-editor-local-fixture
  HostName 127.0.0.1
  Port 2222
  User memfixture
  IdentityFile /root/.ssh/fixture
  IdentitiesOnly yes
EOF
/usr/sbin/sshd -p 2222 -o ListenAddress=127.0.0.1 -o PasswordAuthentication=yes -o PermitRootLogin=no -o HostKey=/etc/ssh/ssh_host_ed25519_key

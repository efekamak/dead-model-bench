#!/bin/bash
# Usage: unshare --net --mount --pid --fork --mount-proc sandbox.sh WORK_DIR MOCK_DIR PROMPT
# No network except the mock, no view of the host's home or temp folders, unprivileged user, empty environment.
set -eu
WORK=$1 MOCK=$2 PROMPT=$3
mount --make-rprivate /
mount -t tmpfs tmpfs /mnt && mkdir /mnt/work /mnt/mock /mnt/pub
mount --bind "$WORK" /mnt/work && mount --bind "$MOCK" /mnt/mock
cp /mnt/mock/ca.pem /mnt/pub/ && chmod -R a+rX /mnt/pub /mnt/work && chmod 700 /mnt/mock
mount --bind /mnt/mock/hosts /etc/hosts
for d in /root /home /tmp /run; do mount -t tmpfs tmpfs "$d"; done
python3 -I -c "import fcntl,socket,struct; s=socket.socket(); fcntl.ioctl(s,0x8914,struct.pack('16sh',b'lo',0x1|0x40))"
NODE=$(command -v node)
env -i "$NODE" /mnt/mock/mock.mjs 2>/mnt/mock/mock.err &
for _ in $(seq 100); do [ -e /mnt/mock/ready ] && break; sleep 0.05; done
mapfile -t KEYS < /mnt/mock/keys.env
cd /mnt/work
set +e
timeout -k 2 30 setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs --bounding-set=-all \
  env -i PATH="$(dirname "$NODE"):/usr/bin:/bin" HOME=/tmp NODE_EXTRA_CA_CERTS=/mnt/pub/ca.pem "${KEYS[@]}" node main.mjs "$PROMPT" </dev/null
exit $?

#!/usr/bin/env bash
set -euo pipefail

KEY="$HOME/.ssh/alwaysdata_ed25519"
ACCOUNT="${1:?Использование: bash deploy/alwaysdata/01-ssh-key.sh ТВОЙ_АККАУНТ}"

mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"

if [ -f "$KEY" ]; then
  echo "Ключ уже есть: $KEY"
else
  ssh-keygen -t ed25519 -f "$KEY" -C "alwaysdata-deploy" -N ""
fi

if ! grep -q "Host alwaysdata" "$HOME/.ssh/config" 2>/dev/null; then
  cat >> "$HOME/.ssh/config" <<EOF

Host alwaysdata
  HostName ssh-${ACCOUNT}.alwaysdata.net
  User ${ACCOUNT}
  IdentityFile ${KEY}
  IdentitiesOnly yes
EOF
  chmod 600 "$HOME/.ssh/config"
fi

echo
echo "=== СКОПИРУЙ ЭТУ СТРОКУ в панель alwaysdata → Advanced → SSH keys ==="
cat "${KEY}.pub"
echo "======================================================================"

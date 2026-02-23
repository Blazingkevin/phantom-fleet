#!/bin/bash
# Fund a Stellar testnet account via Friendbot
# Usage: ./fund.sh GXXXX...

if [ -z "$1" ]; then
  echo "Usage: ./fund.sh <STELLAR_PUBLIC_KEY>"
  echo "Example: ./fund.sh GDXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
  exit 1
fi

echo "Funding $1 on Stellar Testnet..."
curl -s "https://friendbot.stellar.org?addr=$1" | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    if 'successful' in data:
        print('✅ Account funded successfully!')
    elif 'detail' in data:
        print(f'ℹ️  {data[\"detail\"]}')
    else:
        print('✅ Done')
except:
    print('✅ Request sent')
"

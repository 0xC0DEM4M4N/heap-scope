#!/bin/bash
# Test your Polar access token directly

TOKEN="$1"

if [ -z "$TOKEN" ]; then
  echo "Usage: ./test-token.sh <your-polar-access-token>"
  echo ""
  echo "Get your token from the OAuth callback or from Polar Flow."
  exit 1
fi

echo "=== Testing Polar Access Token ==="
echo ""

echo "1. Test /v3/users (register/get user):"
curl -s -w "\nHTTP_CODE: %{http_code}\n" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/json" \
  "https://www.polaraccesslink.com/v3/users" | tail -5
echo ""

echo "2. Test /v3/users/sleep (sleep data):"
curl -s -w "\nHTTP_CODE: %{http_code}\n" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/json" \
  "https://www.polaraccesslink.com/v3/users/sleep" | tail -5
echo ""

echo "3. Test /v3/users/nightly-recharge (recovery):"
curl -s -w "\nHTTP_CODE: %{http_code}\n" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/json" \
  "https://www.polaraccesslink.com/v3/users/nightly-recharge" | tail -5
echo ""

echo "4. Test /v3/users/activity (activity):"
curl -s -w "\nHTTP_CODE: %{http_code}\n" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/json" \
  "https://www.polaraccesslink.com/v3/users/activity" | tail -5
echo ""

echo "=== Done ==="
echo ""
echo "HTTP codes:"
echo "  200 = token works, data returned"
echo "  401 = token is invalid/expired"
echo "  403 = user hasn't accepted consents"
echo "  404 = no data available yet"
echo "  409 = user already registered (for /v3/users POST)"

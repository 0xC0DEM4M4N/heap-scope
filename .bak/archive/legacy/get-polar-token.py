import requests
import urllib.parse

# 1. Configuration - Replace these with your details from https://admin.polaraccesslink.com
CLIENT_ID = "9eab5c3c-33ae-41c0-a029-8f844033e8a3"
CLIENT_SECRET = "4dacdcb6-231f-4cb9-b978-90a7b72bf710"
REDIRECT_URL = "http://localhost"  # Must match the redirect URI set in your app registration

def get_auth_url():
    """Generates the URL where you need to go to authorize the app."""
    return (
        f"https://flow.polar.com/oauth2/authorization?"
        f"response_type=code&client_id={CLIENT_ID}&redirect_uri={REDIRECT_URL}&scope=accesslink.read_all"
    )

def exchange_code_for_token(auth_code):
    # This MUST include /v2/oauth2/token
    token_url = "https://polarremote.com/v2/oauth2/token"
    
    print(f"DEBUG: Now sending request to: {token_url}")
    print(f"DEBUG: Auth code: {auth_code.strip()}")
    
    payload = {
        "grant_type": "authorization_code",
        "code": auth_code.strip(),
        "redirect_uri": "http://localhost" 
    }
    
    headers = {
        "Content-Type": "application/x-www-form-urlencoded"
    }
    
    # Encode payload as a string, matching curl's --data-urlencode behavior
    data = urllib.parse.urlencode(payload)
    print(f"DEBUG: Encoded payload: {data}")
    
    response = requests.post(
        token_url, 
        auth=(CLIENT_ID, CLIENT_SECRET), 
        headers=headers,
        data=data
    )
    
    print(f"DEBUG: Response status: {response.status_code}")
    print(f"DEBUG: Response body: {response.text}")
    
    if response.status_code == 200:
        print("✅ Token Exchange Successful!")
        return response.json()
    else:
        print(f"❌ Error {response.status_code}: {response.text}")
        return {}



def register_user(access_token):
    """Registers the user with the v3 API - essential step before data fetching."""
    url = "https://www.polaraccesslink.com/v3/users"
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": f"Bearer {access_token}"
    }
    # member-id can be any unique string you use to identify this user in your system
    data = {"member-id": "unique_user_id_123"} 
    
    response = requests.post(url, headers=headers, json=data)
    return response.json()

# --- STEP-BY-STEP EXECUTION ---

# Step 1: Get the link and open it in your browser
print(f"1. Visit this URL to authorize: {get_auth_url()}")

# Step 2: Paste the 'code' from your redirect URL (e.g., ?code=abcdef123)
auth_code = input("2. Enter the 'code' parameter from the redirect URL: ")

# Step 3: Exchange for token
token_data = exchange_code_for_token(auth_code)
access_token = token_data.get("access_token")
print(f"3. Access Token received: {access_token}")

# Step 4: Register the user (required once per user)
if access_token:
    reg_response = register_user(access_token)
    print(f"4. Registration Response: {reg_response}")

def get_user_exercises(access_token):
    # Ensure the token string is clean (no accidental spaces or newlines)
    clean_token = access_token.strip()
    
    url = "https://www.polaraccesslink.com/v3/exercises"
    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {clean_token}"
    }
    
    print(f"--- Sending request to {url} ---")
    response = requests.get(url, headers=headers)
    
    if response.status_code == 200:
        print("✅ Success!")
        return response.json()
    elif response.status_code == 204:
        return "No new exercises available."
    else:
        # This will help you see if Polar is sending back specific JSON error info
        return f"❌ Error {response.status_code}: {response.text}"

def get_continuous_heart_rate(access_token, date):
    """Fetch continuous heart rate data for a specific date (format: YYYY-MM-DD)"""
    clean_token = access_token.strip()
    
    url = f"https://www.polaraccesslink.com/v3/users/continuous-heart-rate/{date}"
    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {clean_token}"
    }
    
    print(f"--- Sending request to {url} ---")
    response = requests.get(url, headers=headers)
    
    if response.status_code == 200:
        print("✅ Success!")
        return response.json()
    elif response.status_code == 204:
        return "No heart rate data available for this date."
    else:
        return f"❌ Error {response.status_code}: {response.text}"

# Re-run with your saved access token
# exercises = get_user_exercises("PASTE_YOUR_TOKEN_HERE")
# print(exercises)
# heart_rate = get_continuous_heart_rate("PASTE_YOUR_TOKEN_HERE", "2026-01-01")
# print(heart_rate)

# Test it out
if access_token:
    print("\n--- Fetching Exercises ---")
    exercises = get_user_exercises(access_token)
    print(exercises)

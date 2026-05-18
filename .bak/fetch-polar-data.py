import requests
from datetime import datetime, timedelta

# ===== PASTE YOUR BEARER TOKEN HERE =====
ACCESS_TOKEN = "a7c3d25babea723439fb9d983fccbc66"
# =========================================

BASE_URL = "https://www.polaraccesslink.com/v3"

def get_headers():
    return {
        "Accept": "application/json",
        "Authorization": f"Bearer {ACCESS_TOKEN}"
    }

def register_user(member_id="unique_user_id_123"):
    """Register the user with the v3 API - essential step before data fetching"""
    print(f"\n📝 Registering user with member_id: {member_id}...")
    url = "https://www.polaraccesslink.com/v3/users"
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": f"Bearer {ACCESS_TOKEN}"
    }
    data = {"member-id": member_id}
    
    response = requests.post(url, headers=headers, json=data)
    print(f"  Calling: {url}")
    
    if response.status_code in [200, 201]:
        print("✅ User registered successfully!")
        return response.json()
    elif response.status_code == 409:
        print("⚠️  User already registered (409 Conflict - this is fine!)")
        return response.json() if response.text else f"Already registered"
    else:
        print(f"❌ Registration error {response.status_code}: {response.text}")
        return response.json() if response.text else f"Error {response.status_code}"

def fetch_data(endpoint):
    """Generic function to fetch data from Polar API"""
    url = f"{BASE_URL}{endpoint}"
    print(f"  Calling: {url}")
    response = requests.get(url, headers=get_headers())
    
    if response.status_code == 200:
        return response.json()
    elif response.status_code == 204:
        return "No data available"
    else:
        return f"Error {response.status_code}: {response.text}"

def get_user_info():
    """Get user profile information"""
    print("\n📋 Fetching User Info...")
    return fetch_data("/users")

def get_exercises():
    """Get all exercises"""
    print("\n🏃 Fetching Exercises...")
    return fetch_data("/exercises")

def get_continuous_heart_rate(date):
    """Get continuous heart rate for a specific date (YYYY-MM-DD)"""
    print(f"\n❤️ Fetching Heart Rate for {date}...")
    return fetch_data(f"/users/continuous-heart-rate/{date}")

def get_activity_summary(date):
    """Get activity summary for a specific date (YYYY-MM-DD)"""
    print(f"\n📊 Fetching Activity Summary for {date}...")
    return fetch_data(f"/users/activity-summary/{date}")

def get_sleep_data(date):
    """Get sleep data for a specific date (YYYY-MM-DD)"""
    print(f"\n😴 Fetching Sleep Data for {date}...")
    return fetch_data(f"/users/sleep/{date}")

def get_training_load():
    """Get training load"""
    print("\n⚡ Fetching Training Load...")
    return fetch_data("/training-load")

def get_sleep(date=None):
    """Get sleep data for a specific date or all sleep from last 28 days"""
    if date:
        print(f"\n😴 Fetching Sleep Data for {date}...")
        return fetch_data(f"/users/sleep/{date}")
    else:
        print("\n😴 Fetching all sleep data (last 28 days)...")
        return fetch_data("/users/sleep")

def get_daily_activity(date=None):
    """Get activity data for a date or all activities from last 28 days"""
    if date:
        print(f"\n🏃 Fetching Activity for {date}...")
        return fetch_data(f"/users/activities/{date}")
    else:
        print("\n🏃 Fetching all activities (last 28 days)...")
        return fetch_data("/users/activities")

def get_nightly_recharge(date=None):
    """Get nightly recharge recovery data"""
    if date:
        print(f"\n🌙 Fetching Nightly Recharge for {date}...")
        return fetch_data(f"/users/nightly-recharge/{date}")
    else:
        print("\n🌙 Fetching all nightly recharge data (last 28 days)...")
        return fetch_data("/users/nightly-recharge")

def get_cardio_load():
    """Get cardio/training load data"""
    print("\n💪 Fetching Cardio Load (last 28 days)...")
    return fetch_data("/users/cardio-load/")

def get_all_data_for_date(date):
    """Fetch all available data for a specific date"""
    print(f"\n{'='*50}")
    print(f"Fetching ALL data for {date}")
    print(f"{'='*50}")
    
    data = {
        "heart_rate": get_continuous_heart_rate(date),
        "activity_summary": get_activity_summary(date),
        "sleep": get_sleep_data(date),
    }
    return data

def get_all_data():
    """Fetch all available data"""
    print(f"\n{'='*50}")
    print("Fetching ALL available data")
    print(f"{'='*50}")
    
    data = {
        "user_info": get_user_info(),
        "exercises": get_exercises(),
        "training_load": get_training_load(),
    }
    
    # Get data for last 7 days
    print("\nFetching data for last 7 days...")
    for i in range(7):
        date = (datetime.now() - timedelta(days=i)).strftime("%Y-%m-%d")
        data[f"day_{i}"] = get_all_data_for_date(date)
    
    return data

# ===== CHOOSE WHAT YOU WANT TO FETCH =====

# First, register the user (required once per user)
print("Step 1: Registering user...")
register_result = register_user()
print(f"Registration result: {register_result}\n")

# Now fetch some actual data - uncomment what you want:
import json

# Option 1: Exercises (training sessions)
# print("=" * 50)
# exercises = get_exercises()
# print(json.dumps(exercises, indent=2)[:800] if isinstance(exercises, dict) else str(exercises)[:800])

# Option 2: Sleep data for last 28 days
# print("=" * 50)
# sleep_data = get_sleep()
# print(json.dumps(sleep_data, indent=2)[:1500])

# Option 3: Continuous Heart Rate for a specific date
print("=" * 50)
hr_data = get_continuous_heart_rate("2026-04-20")
print(json.dumps(hr_data, indent=2)[:1500])

# Option 4: Nightly Recharge (includes HRV - heart rate variability)
# print("=" * 50)
# recharge_data = get_nightly_recharge()
# print(json.dumps(recharge_data, indent=2)[:1500])

# Option 3: Sleep data for specific date
# sleep_data = get_sleep("2026-04-20")
# print(json.dumps(sleep_data, indent=2)[:800])

# Option 4: Daily activity for last 28 days
# activity_data = get_daily_activity()
# print(json.dumps(activity_data, indent=2)[:800])

# Option 5: Daily activity for specific date
# activity_data = get_daily_activity("2026-04-20")
# print(json.dumps(activity_data, indent=2)[:800])

# Option 6: Nightly recharge (recovery data)
# recharge_data = get_nightly_recharge()
# print(json.dumps(recharge_data, indent=2)[:800])

# Option 7: Cardio load
# cardio_data = get_cardio_load()
# print(json.dumps(cardio_data, indent=2)[:800])

# Option 1: Get everything
# all_data = get_all_data()
# print("\n✅ Done! Here's your data:")
# print(all_data)

# Option 2: Get just today's data
# today = datetime.now().strftime("%Y-%m-%d")
# today_data = get_all_data_for_date(today)
# print("\n✅ Done! Here's your data:")
# import json
# print(json.dumps(today_data, indent=2))

# Option 3: Get a specific date
# specific_date = "2026-01-01"
# data = get_all_data_for_date(specific_date)
# print("\n✅ Done! Here's your data:")
# import json
# print(json.dumps(data, indent=2))

# Option 4: Get just exercises
# exercises = get_exercises()
# print("\n✅ Done! Here are your exercises:")
# import json
# print(json.dumps(exercises, indent=2))

# Option 5: Get just heart rate for a date
# heart_rate = get_continuous_heart_rate("2026-01-01")
# print("\n✅ Done! Here's your heart rate data:")
# import json
# print(json.dumps(heart_rate, indent=2))

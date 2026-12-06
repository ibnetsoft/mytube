
import os
from urllib.parse import urlsplit
from supabase import create_client

def get_first_user():
    url = os.environ["NEXT_PUBLIC_SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    origin = urlsplit(url)
    if not key or origin.scheme != 'https' or not origin.hostname or origin.username or origin.password or origin.query or origin.fragment:
        raise ValueError('Explicit HTTPS server configuration is required')
    
    supabase = create_client(url, key)
    # Note: Using auth.admin requires service_role key
    users = supabase.auth.admin.list_users()
    if users:
        for user in users:
            print(f"ID: {user.id}, Email: {user.email}")
    else:
        print("No users found")

if __name__ == "__main__":
    try:
        get_first_user()
    except Exception as e:
        print("User lookup failed; credential details omitted.")
        raise SystemExit(1)

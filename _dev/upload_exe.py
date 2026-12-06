import httpx
import os
from urllib.parse import urlsplit

def main():
    if os.environ.get("AIR_STUDIO_OPERATOR_APPLY") != "1":
        raise RuntimeError("Explicit operator apply approval is required for this legacy upload tool.")
    supabase_url = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
    supabase_key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    file_path = os.environ["AIR_STUDIO_LEGACY_UPLOAD_FILE"]
    origin = urlsplit(supabase_url)
    if not supabase_key or origin.scheme != 'https' or not origin.hostname or origin.username or origin.password or origin.query or origin.fragment:
        raise ValueError('Explicit HTTPS server configuration is required')

    headers = {
        "Authorization": f"Bearer {supabase_key}",
    }

    print(f"Uploading {file_path} to Supabase Storage...")

    # 1. Ensure bucket exists
    try:
        print("Checking/Creating 'downloads' bucket...")
        bucket = httpx.post(
            f"{supabase_url}/storage/v1/bucket", 
            headers=headers, 
            json={"id": "downloads", "name": "downloads", "public": True},
            timeout=10.0, follow_redirects=False
        )
        if bucket.status_code not in (200, 201, 409):
            raise RuntimeError('Bucket request rejected')
    except Exception as e:
        raise RuntimeError("Bucket request failed; credential details omitted.") from None

    # 2. Upload file
    filename = "MyTubeStudio_v2.0.1.exe"
    upload_url = f"{supabase_url}/storage/v1/object/downloads/{filename}"

    try:
        with open(file_path, "rb") as f:
            # We need a large timeout for 150MB
            res = httpx.post(
                upload_url,
                headers={**headers, "Content-Type": "application/octet-stream", "x-upsert": "true"},
                content=f,
            timeout=600.0, follow_redirects=False
            )
            if res.status_code == 200:
                public_url = f"{supabase_url}/storage/v1/object/public/downloads/{filename}"
                print(f"\n✅ Upload Successful!")
                print(f"Public URL: {public_url}")
            else:
                print(f"\n❌ Upload Failed: {res.status_code}")
                raise RuntimeError("Upload rejected; response details omitted.")
    except Exception as e:
        raise RuntimeError("Upload failed; credential details omitted.") from None

if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Legacy upload failed; credential details omitted.")
        raise SystemExit(1)

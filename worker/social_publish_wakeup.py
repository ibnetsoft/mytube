"""Best-effort final-commit wakeup; durable receipts/cron remain authoritative."""
import os
import requests


def notify_committed_final(job_id):
    token = (os.environ.get('WEBTOON_REVIEW_WORKER_TOKEN') or '').strip()
    if not token:
        return False
    try:
        response = requests.post(
            'https://studio.airing.work/api/worker/social-publishing',
            headers={'Authorization': 'Bearer ' + token},
            json={'job_id': job_id}, timeout=10, allow_redirects=False)
        return response.status_code == 202
    except requests.RequestException:
        return False

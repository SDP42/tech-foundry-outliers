"""Prints the turns and tool calls TrueForge stored for one session."""
import json, sys, urllib.request
from collections import Counter

sid = sys.argv[1]
def get(path, limit):
    rows, token = [], ''
    while True:
        page = json.load(urllib.request.urlopen(f'http://localhost:8790/api/v1/sessions/{sid}/{path}?limit={limit}{token}'))
        rows += page['data']
        nxt = (page.get('pagination') or {}).get('next_page_token')
        if not nxt: return rows
        token = f'&page_token={nxt}'

events = [e['event'] for e in get('events', 100)]
calls = Counter(c['tool_info']['name'] for e in events if e['type'] == 'model.message' for c in e.get('tool_calls') or [])
print(f'session  http://localhost:8790/sessions/{sid}\nturns    {len(get("turns", 25))}\ntool calls')
for name, n in calls.most_common(): print(f'  {n:>3}  {name}')

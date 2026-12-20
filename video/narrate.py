#!/usr/bin/env python3
"""
Records the narration in story.json with a Gemini voice, one take per scene, and finds where each line starts.
The key is read from the git-ignored cartograph.config.json. Output: build/voice/<scene>.wav and voice.json.

  python3 video/narrate.py [scene ...]
"""
import array, base64, json, math, os, re, subprocess, sys, time, urllib.error, urllib.request, wave

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'build', 'voice'); os.makedirs(OUT, exist_ok=True)
STORY = json.load(open(os.path.join(HERE, 'story.json')))
KEYS = [p['auth']['api_key'] for p in json.load(open(os.path.join(HERE, '..', 'cartograph.config.json')))['providers'] if p.get('auth', {}).get('api_key')]
RATE = 24000

def take(lines):
    body = {'contents': [{'parts': [{'text': STORY['style'] + '\n\n' + '\n\n'.join(lines).replace('TrueFoundry', 'True Foundry').replace('TrueForge', 'True Forge')}]}],
            'generationConfig': {'responseModalities': ['AUDIO'], 'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': STORY['voice']}}}}}
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{STORY["model"]}:generateContent'
    for n in range(8):
        req = urllib.request.Request(url, json.dumps(body).encode(), {'content-type': 'application/json', 'x-goog-api-key': KEYS[n % len(KEYS)]})
        try: return base64.b64decode(json.load(urllib.request.urlopen(req, timeout=120))['candidates'][0]['content']['parts'][0]['inlineData']['data'])
        except urllib.error.HTTPError as e:
            print('  retry', e.code, json.loads(e.read() or '{}').get('error', {}).get('message', '')[:160], flush=True)
            if e.code not in (429, 500, 503): raise SystemExit(1)
            time.sleep(4 if n % len(KEYS) < len(KEYS) - 1 else 30)
        except KeyError: print('  no audio, again', flush=True)
    raise SystemExit('the voice service kept refusing')

def lines_in(path, style, lines):
    """Where each line starts and ends. The pauses that split the audio are chosen so every sentence gets about the
    time its length asks for (dynamic programming). The voice reads the style note aloud too, so it is matched and skipped."""
    w = wave.open(path); s = array.array('h', w.readframes(w.getnframes())); step = RATE // 100
    loud = [math.sqrt(sum(x * x for x in s[i:i + step]) / step) > 260 for i in range(0, len(s) - step, step)]
    on = [i for i, x in enumerate(loud) if x]
    gaps = [(on[0], on[0])] + [(a, b) for a, b in zip(on, on[1:]) if b - a > 9] + [(on[-1] + 1, on[-1] + 1)]
    def fit(parts, first_gap=None):
        size, best = [len(p) + 5 for p in parts], None
        for rate in [r / 100 for r in range(11, 23)]:                # characters per 10 ms
            row = {g: (0, []) for g in ([0] if first_gap is None else first_gap)}
            for k, n in enumerate(size):
                want, new = n / rate, {}
                for g in range(1, len(gaps)):
                    pause = min(gaps[g][1] - gaps[g][0], 80) / 80
                    for p, (c, path_) in row.items():
                        if p >= g or (k == len(size) - 1 and g != len(gaps) - 1): continue
                        cost = c + ((gaps[g][0] - gaps[p][1] - want) / (want + 60)) ** 2 * 6 - pause * .5
                        if g not in new or cost < new[g][0]: new[g] = (cost, path_ + [(p, g)])
                row = new
            if row and (best is None or min(row.values())[0] < best[0]): best = min(row.values())
        return best
    split = lambda t: re.split(r'(?<=[.!?:]) ', t)
    pieces = [(i, p) for i, l in enumerate([style] + lines if style else lines) for p in split(l)]
    spans = fit([p for _, p in pieces])[1]; off = 1 if style else 0
    out = []
    for i, l in enumerate(lines):
        own = [sp for (j, _), sp in zip(pieces, spans) if j == i + off]
        out.append({'text': l, 'from': gaps[own[0][0]][1] / 100, 'to': gaps[own[-1][1]][0] / 100,
                    'parts': [[p, gaps[a][1] / 100, gaps[b][0] / 100] for p, (a, b) in zip(split(l), own)]})
    return out

saved = os.path.join(OUT, 'voice.json'); voice = json.load(open(saved)) if os.path.exists(saved) else {}
ALIGN = '--align' in sys.argv                                     # only find the lines again, in the audio already recorded
for name in [a for a in sys.argv[1:] if a != '--align'] or STORY['scenes']:
    path = os.path.join(OUT, name + '.wav')
    if not (ALIGN and os.path.exists(path)): open(path, 'wb').write(take(STORY['scenes'][name]))
    voice[name] = lines_in(path, STORY['style'], STORY['scenes'][name]); json.dump(voice, open(saved, 'w'), indent=1)
    print(name, *(f"{l['from']:.1f}-{l['to']:.1f} ({len(l['text']) / (l['to'] - l['from']):.0f}/s)" for l in voice[name]), flush=True)
print('speech', round(sum(v[-1]['to'] - v[0]['from'] for v in voice.values()), 1), 's')

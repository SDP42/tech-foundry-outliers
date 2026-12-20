#!/usr/bin/env python3
"""
Builds the demo video (build/cartograph.mp4 and .srt) from the story, its narration, the 3D stage and the live terminal recording.

  python3 video/record_terminal.py <flask>     once: run the three tasks for real          -> build/terminal.json
  python3 video/narrate.py                     once: record the narration (Gemini voice)   -> build/voice/
  python3 video/make_video.py                  the video;  `plan` only writes film.json, `stills 10 20` draws single frames

Needs: pip install pyte numpy; ffmpeg; Chrome; `npm i puppeteer-core` (or PUPPETEER=<path>); `npm install` here and in site/.
Nothing in the terminal is cut. Waiting is fast-forwarded, with the speed and the real time on screen.
"""
import json, os, re, subprocess, sys, wave
import numpy as np
from record_terminal import BUILD, COLS, HERE, HOLD, ROWS, timeline

ROOT, VOICE, SR = os.path.join(HERE, '..'), os.path.join(BUILD, 'voice'), 48000
LEAD, TAIL, GAP = .75, .75, .42
WAIT = {('A', 1): 1.3, ('B', 2): .9, ('B', 3): .5, ('B', 4): 1.0, ('C', 1): .5, ('C', 2): .7, ('end', 1): .9}   # extra seconds before a line
SHOWN = [('Two point four seconds', '2.4 seconds'), ('Fifty six tests', '56 tests')]                          # spoken one way, written another
NAMES = {'A': ('Task A', 'Edit one function'), 'B': ('Task B', 'Build a feature, no files named'), 'C': ('Task C', 'Survive a broken model')}
# what must be on the terminal when a line part begins: (line, part, text in the recording)
ANCHORS = {'A': [(0, 2, 'Instruction: Treat'), (1, 0, 'proposal in'), (1, 1, 'must now be False')],
           'B': [(0, 1, 'Instruction: Add'), (1, 0, 'LEDGER'), (2, 0, 'exit 2'), (3, 0, 'You exceeded your current quota'), (3, 1, 'relay attempt'), (4, 0, 'GATE pass'), (4, 1, 'Changeset:'), (5, 0, '56 passed'), (6, 0, 'tool calls\r')],
           'C': [(0, 1, 'key is now invalid'), (1, 0, 'relay backoff'), (2, 0, 'proposal in'), (2, 1, 'git status')]}
# (line, part, offset, seconds, kind, text): the number or line from the recording that matters now
CARDS = {'A': [(1, 0, 0, 2.6, '', 'proposal in 2.4s'), (1, 1, .5, 9, 'ok', 'FLASK_DEBUG=off  →  False')],
         'B': [(0, 1, 0, 2, '', 'Files named in the request: 0'), (1, 0, .3, 3, '', 'cli.py  ·  test_cli.py  ·  cli.rst'), (2, 0, 0, 3.6, 'bad', 'pytest tests/test_cli.py  →  failed'), (3, 0, .2, 2.5, 'warn', '429  quota exceeded'), (3, 1, .4, 1.5, 'warn', 'new session started'),
               (4, 0, .5, 2, 'ok', 'GATE pass'), (4, 1, .4, 2.4, 'ok', 'applied 4 of 4 hunks in 3 files'), (5, 0, 0, 2.2, 'ok', '56 passed, 3 skipped'), (5, 0, 2.9, 2.2, 'ok', '"SECRET_KEY": "***"'), (6, 0, .2, 9, '', '32 tool calls on record')],
         'C': [(0, 1, 0, 2.3, 'bad', 'API key not valid'), (1, 0, 1.6, 2.4, 'warn', 'relayed  →  gemini-3.1-flash-lite'), (2, 0, 0, 1.2, 'ok', 'proposal in 5.2s'), (2, 1, .5, 9, 'ok', 'nothing to commit, working tree clean')]}
CUES = {'A': [(0, 2, 0), (1, 0, 0), (1, 1, .5)], 'B': [(1, 0, 0), (1, 0, 1.9), (2, 0, 0), (3, 0, 0), (3, 1, .8), (4, 0, .5), (4, 1, .3)], 'C': [(0, 1, .3), (1, 0, 0), (2, 0, 0), (2, 1, 0)]}
COLORS = {'black': '#6e7d78', 'red': '#ff8a7a', 'green': '#7fd6a2', 'brown': '#ffb26b', 'yellow': '#ffb26b', 'blue': '#8cb4ff', 'magenta': '#dca0e6', 'cyan': '#82cdcd'}

def recording(tid, at, length):
    """The task's recording on the film's clock: every anchor lands on its line, and the time between is compressed evenly."""
    import pyte
    events, _ = timeline(); marks = [i for i, e in enumerate(events) if '\x1b]2;Task' in e[3]] + [len(events)]; k = 'ABC'.index(tid); ev = events[marks[k]:marks[k + 1]]
    plain = lambda s: re.sub(r'\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]', '', s)
    points, i, text = [(0, .6)], 0, ''
    for l, p, want in ANCHORS[tid]:
        while want not in text:
            if i >= len(ev): sys.exit(f'Task {tid}: "{want}" is not in the recording')
            text += plain(ev[i][3]); i += 1
        points.append((i - 1, at(l, p) - .15)); text = ''
    points.append((len(ev) - 1, min(length - .3, points[-1][1] + 2.4)))
    when, segs = [0.0] * len(ev), []
    for (a, ta), (b, tb) in zip(points, points[1:]):
        w = [min(ev[n][2] - ev[n - 1][2], 1.2) + min(1.0, sum(map(float, HOLD.findall(ev[n - 1][3])))) * .6 + .002 for n in range(a + 1, b + 1)]; t = ta; scale = max(.05, tb - ta) / max(sum(w), 1e-6)
        when[a] = max(when[a], ta)
        for n, x in zip(range(a + 1, b + 1), w): t += x * scale; when[n] = t
        for n in range(a, b): segs.append([when[n], when[n + 1], ev[n][2] - ev[0][2], ev[n + 1][2] - ev[0][2]])
    # join neighbouring pieces, so the speed on screen is readable instead of flickering
    joined = []
    for s in segs:
        if joined and s[1] - joined[-1][0] < 1.6: joined[-1][1], joined[-1][3] = s[1], s[3]
        else: joined.append(s[:])
    screen = pyte.Screen(COLS, ROWS); stream = pyte.Stream(screen); shots, last, i = [], {}, 0
    for frame in range(int(length * 30) + 1):
        t = frame / 30; j = i
        while i < len(ev) and when[i] <= t: stream.feed(HOLD.sub('', ev[i][3])); i += 1
        if i == j: continue
        diff = {}
        for y in range(ROWS):
            runs, row = [], screen.buffer[y]
            for x in range(COLS):
                ch = row[x]; st = (COLORS.get(ch.fg), bool(ch.bold))
                if runs and (runs[-1][1], runs[-1][2]) == st: runs[-1][0] += ch.data
                else: runs.append([ch.data, *st])
            while runs and not runs[-1][0].strip(): runs.pop()
            if last.get(y) != runs: diff[y] = last[y] = runs
        if diff: shots.append([t, 0, diff])
    return shots, joined

def plan():
    story, voice = json.load(open(os.path.join(HERE, 'story.json')))['scenes'], json.load(open(os.path.join(VOICE, 'voice.json')))
    scenes, captions, clips, t = [], [], [], 0.0
    for sid in story:
        start, t, lines = t, t + LEAD, []
        for n, l in enumerate(voice[sid]):
            t += (GAP if n else 0) + WAIT.get((sid, n), 0); off = t - l['from']; clips.append((sid, l['from'], l['to'], t)); lines.append([p[1] + off for p in l['parts']])
            for text, a, b in l['parts']:
                for said, shown in SHOWN: text = text.replace(said, shown)
                words = text.split(); size = [len(w) + 2 + 3 * (w[-1] in ',.') for w in words]; pos, timed = 0, []
                for w, z in zip(words, size): timed.append([w, a + off + (b - a) * pos / sum(size), a + off + (b - a) * (pos + z) / sum(size)]); pos += z
                chunk = []
                for k, w in enumerate(timed):
                    chunk.append(w); rest = len(timed) - k - 1
                    if not rest or (len(chunk) >= 3 and w[0][-1] in ',' and rest > 1) or (len(chunk) >= 6 and rest > 2) or sum(len(c[0]) + 1 for c in chunk) > 40:
                        captions.append({'from': chunk[0][1], 'to': w[2], 'words': chunk}); chunk = []
            t += l['to'] - l['from']
        t += TAIL; scenes.append({'id': sid, 'start': start, 'len': t - start, 'lines': lines})
    joined = []                                                   # very short captions ("Done!" "it says.") share one line
    for c in captions:
        p = joined[-1] if joined else None
        if p and c['from'] - p['to'] < .75 and min(len(p['words']), len(c['words'])) < 3 and sum(len(w[0]) + 1 for w in p['words'] + c['words']) <= 44: p['words'] += c['words']; p['to'] = c['to']
        else: joined.append(c)
    captions = joined
    for a, b in zip(captions, captions[1:]): a['to'] = b['from'] if b['from'] - a['to'] < .45 else a['to'] + .3
    length = round(t + 2.2, 2); scenes[-1]['len'] += 2.2
    for s in scenes:
        if s['id'] not in NAMES: continue
        at = lambda l, p=0: s['lines'][l][p] - s['start']; tid = s['id']; shots, segs = recording(tid, at, s['len'])
        cards = [{'at': at(l, p) + o, 'to': min(at(l, p) + o + d, s['len']), 'kind': k, 'text': x} for l, p, o, d, k, x in CARDS[tid]]
        for a, b in zip(cards, cards[1:]): a['to'] = min(a['to'], b['at'])
        s['task'] = {'name': NAMES[tid][0], 'sub': NAMES[tid][1], 'shots': shots, 'segs': segs, 'cards': cards, 'cue': [at(l, p) + o for l, p, o in CUES[tid]]}
    film = {'length': length, 'scenes': scenes, 'captions': captions}; json.dump(film, open(os.path.join(BUILD, 'film.json'), 'w'))
    for s in scenes: print(f"  {int(s['start'] // 60)}:{s['start'] % 60:04.1f}  {s['id']}")
    print(f'length {int(length // 60)}:{length % 60:04.1f}'); return film, clips

def sound(film, clips):
    """Voice, a small score and effects, all placed on the film's own cues."""
    n = int(film['length'] * SR); voice, music, fx = np.zeros(n), np.zeros((n, 2)), np.zeros((n, 2)); rng = np.random.default_rng(7)
    def add(buf, t, x, pan=0.0, gain=1.0):
        a = int(t * SR)
        if a < 0: x = x[-a:]; a = 0
        x = x[:max(0, n - a)]
        if buf.ndim == 1: buf[a:a + len(x)] += x * gain
        else: buf[a:a + len(x), 0] += x * gain * np.sqrt((1 - pan) / 2); buf[a:a + len(x), 1] += x * gain * np.sqrt((1 + pan) / 2)
    for sid, a, b, t in clips:
        w = wave.open(os.path.join(VOICE, sid + '.wav')); r = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
        lo = max(0, int((a - .04) * r)); x = x[lo:int((b + .1) * r)].astype(float); f = int(.012 * r); x[:f] *= np.linspace(0, 1, f); x[-f * 4:] *= np.linspace(1, 0, f * 4)
        add(voice, t - .04, np.interp(np.arange(int(len(x) * SR / r)) * r / SR, np.arange(len(x)), x))
    tt = lambda d: np.arange(int(d * SR)) / SR
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    def pad(m, d): t = tt(d); e = np.minimum(1, t / 1.2) * np.minimum(1, (d - t) / 1.4).clip(0); return sum(np.sin(TAU * hz(m) * (1 + x) * t + i) for i, x in enumerate((-.0025, 0, .003))) * e / 3 + .25 * np.sin(TAU * hz(m) * 2 * t) * e
    def pluck(m, d=.9): t = tt(d); return (np.sin(TAU * hz(m) * t) + .4 * np.sin(TAU * 2 * hz(m) * t) * np.exp(-t * 9) + .15 * np.sin(TAU * 3 * hz(m) * t) * np.exp(-t * 14)) * np.exp(-t * 5.5) * np.minimum(1, t / .004)
    def noise(d, lo, hi): m = int(d * SR); f = np.fft.rfft(rng.standard_normal(m)); q = np.fft.rfftfreq(m, 1 / SR); f[(q < lo) | (q > hi)] = 0; x = np.fft.irfft(f, m); return x / np.abs(x).max()
    TAU = 2 * np.pi; beat = 60 / 96; start = {s['id']: s for s in film['scenes']}
    moods = {'night': ([57, 53, 50, 52], 0, 0), 'lost': ([50, 46, 50, 45], 0, 0), 'map': ([48, 55, 57, 53], 1, 0), 'truefoundry': ([53, 55, 48, 57], 1, 1), 'A': ([48, 55, 57, 53], 1, 2), 'B': ([57, 53, 48, 55], 1, 2), 'C': ([50, 57, 53, 55], 1, 2), 'end': ([53, 55, 48, 48], 1, 0)}
    minor = {57, 50, 52, 45}
    for s in film['scenes']:
        roots, arp, drums = moods[s['id']]; t, bar = s['start'], 0
        while t < s['start'] + s['len'] - .4:
            r = roots[bar % 4]; chord = [r, r + (3 if r in minor else 4), r + 7]; d = min(4 * beat + 1.2, film['length'] - t)
            for i, m in enumerate(chord + [r - 12]): add(music, t, pad(m, d), (-.5, .5, 0, 0)[i], .05 if i < 3 else .075)
            for q in range(8):
                u = t + q * beat / 2
                if u > s['start'] + s['len'] - .3: break
                if arp: add(music, u, pluck(chord[[0, 1, 2, 1, 0, 2, 1, 2][q]] + (24 if q % 4 == 3 else 12)), (-.35, .35)[q % 2], .055)
                elif s['id'] == 'night' and q % 4 == 0: add(music, u, pluck(chord[q // 4] + 24, 1.6), .3, .04)
                if drums and q % 2 == 0: x = tt(.22); add(music, u, np.sin(TAU * (48 * x + 9 * (1 - np.exp(-x * 32)))) * np.exp(-x * 15), 0, .16 if q % 4 == 0 else .07)
                if drums > 1: add(music, u, noise(.05, 6000, 15000) * np.exp(-tt(.05) * 80), .2, .022)
            t += 4 * beat; bar += 1
    whoosh = noise(1.1, 250, 5200) * np.sin(np.pi * np.clip(tt(1.1) / 1.1, 0, 1)) ** 3
    tick = lambda: noise(.03, 1500, 7000) * np.exp(-tt(.03) * 160)
    blip = lambda a, b: np.sin(TAU * np.cumsum(np.linspace(a, b, int(.13 * SR))) / SR) * np.exp(-tt(.13) * 22)
    chime = lambda: sum(np.pad(pluck(m, 1.3), (int(i * .07 * SR), int((3 - i) * .07 * SR))) for i, m in enumerate((72, 76, 79, 84))) * .3
    thud = lambda: np.sin(TAU * (70 * tt(.5) - 40 * tt(.5) ** 2)) * np.exp(-tt(.5) * 7) + .4 * noise(.5, 60, 500) * np.exp(-tt(.5) * 12)
    buzz = lambda: np.sign(np.sin(TAU * 110 * tt(.34))) * .25 * np.exp(-tt(.34) * 6) + thud()[:int(.34 * SR)]
    for s in film['scenes'][1:]: add(fx, s['start'] - .6, whoosh, 0, .3)
    L = lambda sid, l, p=0: start[sid]['lines'][l][p]
    for i in range(22): add(fx, L('night', 0, 1) + .2 + i / 13, tick(), -.1, .12)
    add(fx, L('night', 1), blip(700, 1050), .1, .2); add(fx, L('night', 1, 2), blip(800, 1200), .1, .18); add(fx, L('night', 2) - .1, buzz(), 0, .3)
    for d in (1, 2.4, 3.6): add(fx, L('night', 2) + d, thud(), 0, .3)
    add(fx, L('lost', 2) + 1.9, np.sin(TAU * np.cumsum(np.linspace(420, 60, int(.9 * SR))) / SR) * np.linspace(1, 0, int(.9 * SR)), 0, .16)
    for i in range(16): add(fx, L('map', 0, 1) - .1 + i * .08, pluck(60 + [0, 2, 4, 7, 9][i % 5] + 12 * (i // 5), .5), np.sin(i), .07)
    for d, m in ((0, 72), (.9, 76), (1.7, 79)): add(fx, L('map', 2, 1) + d, pluck(m, 1.4), 0, .2)
    add(fx, L('truefoundry', 0, 1) - .1, chime(), 0, .35)
    for d in (0, .65, 1.45): add(fx, L('truefoundry', 1, 1) + d, blip(500, 800), .4, .16)
    add(fx, L('truefoundry', 3) + .25, thud(), 0, .3)
    for tid in 'ABC':
        s = start[tid]; times = [x[0] for x in s['task']['shots']]; prev = -1
        for x in times:
            if x - prev > .07: add(fx, s['start'] + x, tick(), -.3, .035); prev = x
        for c in s['task']['cards']: add(fx, s['start'] + c['at'], {'ok': chime, 'bad': buzz, 'warn': lambda: blip(600, 380), '': lambda: blip(520, 780)}[c['kind']](), 0, {'ok': .2, 'bad': .3}.get(c['kind'], .18))
    add(fx, L('end', 0) + 1.1, tick(), -.3, .5); add(fx, L('end', 1), chime(), 0, .35)
    voice *= .17 / np.sqrt(np.mean(voice[np.abs(voice) > .01] ** 2)); w = int(.12 * SR); env = np.sqrt(np.convolve(voice ** 2, np.ones(w) / w, 'same')); k = np.ones(int(.35 * SR)); duck = 1 - .55 * np.clip(np.convolve(np.clip(env / .05, 0, 1), k / len(k), 'same'), 0, 1)
    fade = np.minimum(1, (n - np.arange(n)) / (2.2 * SR)); mix = voice[:, None] + (music * .8 * duck[:, None] + fx * .75) * fade[:, None]; mix = np.tanh(mix * 1.15) / 1.15
    out = os.path.join(BUILD, 'sound.wav')
    with wave.open(out, 'wb') as f: f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((np.clip(mix, -1, 1) * 32000).astype('<i2').tobytes())
    return out

if __name__ == '__main__':
    film, clips = plan(); spec, args = os.path.join(BUILD, 'film.json'), sys.argv[1:]; stage = os.path.join(HERE, 'film_stage.mjs')
    if args[:1] == ['plan']: sys.exit()
    subprocess.run([os.path.join(ROOT, 'node_modules/.bin/esbuild'), os.path.join(HERE, 'stage/stage.js'), '--bundle', '--minify', f'--outfile={BUILD}/stage/stage.js', f'--alias:three={ROOT}/site/node_modules/three', '--log-level=warning'], check=True, cwd=ROOT)
    if args[:1] == ['stills']: folder = os.path.join(BUILD, 'stills'); os.makedirs(folder, exist_ok=True); sys.exit(subprocess.run(['node', stage, 'stills', spec, folder, *args[1:]]).returncode)
    picture, out = os.path.join(BUILD, 'picture.mp4'), os.path.join(BUILD, 'cartograph.mp4'); audio = sound(film, clips)
    if args[:1] != ['sound']: subprocess.run(['node', stage, 'film', spec, picture, '3'], check=True)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', picture, '-i', audio, '-af', 'loudnorm=I=-15:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out], check=True)
    stamp = lambda s: f'{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{int(s % 60):02d},{int(s % 1 * 1000):03d}'
    open(out[:-3] + 'srt', 'w').write('\n'.join(f"{n}\n{stamp(c['from'])} --> {stamp(c['to'])}\n{' '.join(w[0] for w in c['words'])}\n" for n, c in enumerate(film['captions'], 1)))
    print(out)

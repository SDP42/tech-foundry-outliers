#!/usr/bin/env python3
"""
Builds the demo videos from three real sources: the website (filmed by site_footage.mjs), the live terminal
recording (build/terminal.json, made by record_terminal.py) and the narration in story.json.

  python3 video/make_video.py            -> build/cartograph-full.mp4, build/cartograph-submission.mp4 (and .srt)

Needs: pip install pyte pillow fonttools; ffmpeg; Chrome; `npm i puppeteer-core` (or PUPPETEER=<path>); the site on :5180.
Waiting time in the terminal is fast-forwarded, never cut: the clock keeps running on screen.
"""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from record_terminal import BUILD, HERE, HOLD, W, H, Terminal, timeline

STORY = json.load(open(os.path.join(HERE, 'story.json')))
V = os.path.join(BUILD, 'parts'); os.makedirs(V, exist_ok=True)
FPS, GAP, XF = 30, .28, .5
TITLES = {'A': 'Task A', 'B': 'Task B', 'C': 'Task C'}

def sh(*a): subprocess.run(a, check=True)
def ff(*a): sh('ffmpeg', '-loglevel', 'error', '-y', *a)
def dur(p): return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], capture_output=True, text=True, check=True).stdout)

def speak(name, text):
    """One sentence to one wav, so captions can follow the voice exactly."""
    out = os.path.join(V, f'{name}.wav')
    sh('say', '-v', STORY['voice'], '-r', str(STORY['rate']), '-o', out, '--data-format=LEI16@48000', text)
    return {'text': text, 'wav': out, 'len': dur(out)}

def voice_track(lines, seconds, out):
    inputs = sum((['-i', l['wav']] for l in lines), [])
    mix = ''.join(f'[{i}]adelay={int(l["from"] * 1000)}:all=1[a{i}];' for i, l in enumerate(lines))
    ff(*inputs, '-filter_complex', mix + ''.join(f'[a{i}]' for i in range(len(lines))) + f'amix=inputs={len(lines)}:normalize=0,apad=whole_dur={seconds},atrim=0:{seconds}[o]', '-map', '[o]', '-ac', '2', '-ar', '48000', out)

def scene(sid):
    t, lines = .6, []
    for i, text in enumerate(STORY['scenes'][sid]):
        l = speak(f'{sid}{i}', text); l['from'] = t; l['to'] = t + l['len']; t = l['to'] + GAP + .12; lines.append(l)
    seconds = round(t + .7, 2)
    spec, film = os.path.join(V, f'{sid}.json'), os.path.join(V, f'{sid}-film.mp4')
    json.dump({'id': sid, 'seconds': seconds, 'captions': lines}, open(spec, 'w'))
    sh('node', os.path.join(HERE, 'site_footage.mjs'), spec, film)
    return finish(sid, film, lines, seconds)

def finish(sid, film, lines, seconds):
    wav, out = os.path.join(V, f'{sid}-voice.wav'), os.path.join(V, f'{sid}.mp4')
    voice_track(lines, seconds, wav)
    ff('-i', film, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', str(seconds), out)
    print('made', sid, f'{seconds:.1f} s', flush=True)
    return {'file': out, 'lines': [{k: l[k] for k in ('text', 'from', 'to')} for l in lines], 'seconds': seconds}

def task(tid):
    """One task from the recording. Waits are compressed evenly so that it lasts about the planned time."""
    spec, (events, _) = STORY['tasks'][tid], timeline()
    marks = [i for i, e in enumerate(events) if '\x1b]2;Task' in e[3]] + [len(events)]
    k = 'ABC'.index(tid); ev = events[marks[k]:marks[k + 1]]
    real = [e[2] for e in ev]; holds = [sum(float(x) for x in HOLD.findall(e[3])) for e in ev]
    gaps = [0] + [b - a for a, b in zip(real, real[1:])]
    lines = [dict(speak(f'{tid}{i}', text), anchor=a) for i, (a, text) in enumerate(spec['lines'])]
    anchor, j = {}, 0                                             # event index -> narration line
    plain = lambda s: re.sub(r'\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]', '', s)
    text, n = '', 0
    for i, e in enumerate(ev):
        text += (e[3] if not j else plain(e[3]))
        while j < len(lines) and lines[j]['anchor'] in text: anchor.setdefault(i, []).append(j); j += 1; text = ''
    if j < len(lines): sys.exit(f'Task {tid}: "{lines[j]["anchor"]}" is not in the recording')

    def plan(cap, hold):
        t, talk, at = 0.0, .5, []
        for i in range(len(ev)):
            t += min(gaps[i], cap)
            if i in anchor and t < talk - .4: t = talk - .4       # let the voice finish before the next key moment
            at.append(t)
            for a in anchor.get(i, []): lines[a]['from'] = max(t + .35, talk); lines[a]['to'] = talk = lines[a]['from'] + lines[a]['len']; talk += GAP
            t += holds[i] * hold
        return at, max(t, talk + .6)
    lo, hi = .02, 1.5
    for _ in range(24):
        mid = (lo + hi) / 2
        if plan(mid, .8)[1] > spec['seconds']: hi = mid
        else: lo = mid
    at, seconds = plan(lo, .8)
    seconds = round(seconds, 2)
    film = os.path.join(V, f'{tid}-film.mp4')
    p = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', '15', '-i', '-', '-r', str(FPS),
                          '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', film], stdin=subprocess.PIPE)
    term, i, key, frame = Terminal(), 0, None, b''
    for n in range(int(seconds * 15) + 1):
        t = n / 15
        while i < len(ev) and at[i] <= t: term.feed(ev[i][3]); i += 1
        clock, speed = real[max(i - 1, 0)], 1
        if i and i < len(ev) and gaps[i] > lo:                    # inside a fast-forwarded wait: the clock keeps moving
            start = at[i] - min(gaps[i], lo)
            if t > start: clock += gaps[i] * min(1, (t - start) / lo); speed = gaps[i] / lo
        note = f'fast forward ×{speed:.0f}' if speed > 1.5 else ''
        cap = next((l['text'] for l in lines if l['from'] - .05 <= t < l['to'] + .25), '')
        if key != (i, int(clock - real[0]), note, cap): key, frame = (i, int(clock - real[0]), note, cap), term.draw(clock - real[0], note, cap)
        p.stdin.write(frame)
    p.stdin.close()
    if p.wait(): sys.exit('ffmpeg failed')
    return finish(tid, film, lines, seconds)

def join(name, ids, parts):
    clips = [parts[i] for i in ids]
    fc, v, a, t, srt = [], '[0:v]', '[0:a]', dur(clips[0]['file']), []
    starts = [0.0]
    for i, c in enumerate(clips[1:], 1):
        starts.append(t - XF)
        fc += [f'{v}[{i}:v]xfade=transition=fade:duration={XF}:offset={t - XF:.3f}[v{i}]', f'{a}[{i}:a]acrossfade=d={XF}[a{i}]']
        v, a, t = f'[v{i}]', f'[a{i}]', t + dur(c['file']) - XF
    fc.append(f'{a}loudnorm=I=-16:TP=-1.5:LRA=11[aout]')
    out = os.path.join(BUILD, f'cartograph-{name}.mp4')
    ff(*sum((['-i', c['file']] for c in clips), []), '-filter_complex', ';'.join(fc), '-map', v, '-map', '[aout]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
       '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', out)
    stamp = lambda s: f'{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{int(s % 60):02d},{int(s % 1 * 1000):03d}'
    for s, c in zip(starts, clips): srt += [(s + l['from'], s + l['to'], l['text']) for l in c['lines']]
    open(out[:-3] + 'srt', 'w').write('\n'.join(f'{n}\n{stamp(a)} --> {stamp(b)}\n{x}\n' for n, (a, b, x) in enumerate(srt, 1)))
    length = dur(out)
    print(f'\n{out}  {int(length // 60)}:{length % 60:04.1f}')
    for s, i in zip(starts, ids): print(f'  {int(s // 60)}:{int(s % 60):02d}  {TITLES.get(i, i)}')

if __name__ == '__main__':
    only = sys.argv[1:]                                           # e.g. `make_video.py B outro` rebuilds just those parts
    saved = os.path.join(V, 'parts.json')
    parts = json.load(open(saved)) if only and os.path.exists(saved) else {}
    todo = [i for i in [*STORY['scenes'], *STORY['tasks']] if not only or i in only]
    with ThreadPoolExecutor(3) as pool: parts.update(zip(todo, pool.map(lambda i: scene(i) if i in STORY['scenes'] else task(i), todo)))
    json.dump(parts, open(saved, 'w'))
    for name, ids in STORY['cuts'].items():
        if all(i in parts for i in ids): join(name, ids, parts)

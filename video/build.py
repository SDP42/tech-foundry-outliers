#!/usr/bin/env python3
"""
Builds the Round 1 demo video (<= 4 min) from:
  - narrated slides   (slides.html -> build/slide-*.png, narration.json -> build/vo/*.wav)
  - task recordings   (recordings/taskA.mov, taskB.mov, taskC.mov), optional; placeholders otherwise
  - an edit list      (recordings/edits.json), optional: segments to KEEP per recording, to cut model waits
Effects: slow push-in on slides, crossfades between every clip, narration over recordings
(original audio ducked), a caption bar on task clips, and a final length check.

Usage:  python3 video/build.py            -> video/build/cartograph-demo.mp4
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
B = os.path.join(HERE, 'build')
REC = os.path.join(HERE, 'recordings')
W, H, FPS, XF = 1920, 1080, 30, 0.6          # frame size, frame rate, crossfade seconds
FONT = '/System/Library/Fonts/Helvetica.ttc'
os.makedirs(B, exist_ok=True)

def run(*a):
    subprocess.run(a, check=True)

def dur(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)

def ff(*a):
    run('ffmpeg', '-loglevel', 'error', '-y', *a)

def slide_clip(sid, out):
    """Still slide + its narration, with a gentle 1.00 -> 1.05 push-in."""
    vo = os.path.join(B, 'vo', f'{sid}.wav')
    d = dur(vo) + 1.0
    frames = int(d * FPS)
    ff('-loop', '1', '-i', os.path.join(B, f'slide-{sid}.png'), '-i', vo,
       '-filter_complex',
       f"[0]scale={W*2}:{H*2},zoompan=z='1+0.05*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={FPS},format=yuv420p[v];"
       f"[1]adelay=350|350,apad=whole_dur={d}[a]",
       '-map', '[v]', '-map', '[a]', '-t', f'{d:.3f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
       '-c:a', 'aac', '-ar', '48000', '-ac', '2', out)
    return out

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

def render_png(query, out):
    """Text overlays are rendered by Chrome (this ffmpeg build has no drawtext)."""
    from urllib.parse import quote
    url = 'file://' + os.path.join(HERE, 'caption.html') + '?' + '&'.join(f'{k}={quote(v)}' for k, v in query.items())
    run(CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', f'--window-size={W},{H}',
        '--default-background-color=00000000', f'--screenshot={out}', url)
    return out

def placeholder(task, out, d=12.0):
    png = render_png({'ph': f'Task {task} screen recording goes here'}, os.path.join(B, f'ph-{task}.png'))
    ff('-loop', '1', '-i', png, '-vf', 'format=yuv420p', '-t', f'{d}', '-r', str(FPS), '-c:v', 'libx264', '-crf', '18', out)
    return out

def task_clip(task, caption, out):
    """Recording (cut to the kept segments) scaled to 1080p, narration on top, caption bar."""
    src = next((os.path.join(REC, f) for f in (f'task{task}.mov', f'task{task}.mp4') if os.path.exists(os.path.join(REC, f))), None)
    vo = os.path.join(B, 'vo', f'task{task}-vo.wav')
    if not src:
        print(f'  (no recordings/task{task}.mov yet: using a placeholder)')
        src = placeholder(task, os.path.join(B, f'ph-{task}.mp4'), max(12.0, dur(vo) + 2))
    edits = {}
    ep = os.path.join(REC, 'edits.json')
    if os.path.exists(ep):
        edits = json.load(open(ep)).get(f'task{task}', {})
    keep = edits.get('keep')  # [[start, end], ...] in seconds; omitted = whole clip
    trimmed = os.path.join(B, f'trim-{task}.mp4')
    has_audio = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', src],
                               capture_output=True, text=True).stdout.strip() != ''
    crop = edits.get('crop')  # "w:h:x:y" in source pixels, e.g. to frame the editor window
    vf = (f"crop={crop}," if crop else '') + f"scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=0x07090b,fps={FPS},format=yuv420p"
    if keep:
        parts = ''.join(f"[0:v]trim={s}:{e},setpts=PTS-STARTPTS[v{i}];" for i, (s, e) in enumerate(keep))
        ff('-i', src, '-filter_complex', parts + ''.join(f'[v{i}]' for i in range(len(keep))) + f'concat=n={len(keep)}:v=1:a=0,{vf}[v]',
           '-map', '[v]', '-c:v', 'libx264', '-crf', '18', '-an', trimmed)
    else:
        ff('-i', src, '-vf', vf, '-c:v', 'libx264', '-crf', '18', '-an', trimmed)
    d = max(dur(trimmed), dur(vo) + 1.5)
    k, t = caption.split(' · ', 1)
    bar = render_png({'k': k, 't': t}, os.path.join(B, f'cap-{task}.png'))
    ff('-i', trimmed, '-i', vo, '-loop', '1', '-i', bar,
       '-filter_complex',
       f"[0]tpad=stop_mode=clone:stop_duration={d},trim=0:{d},setpts=PTS-STARTPTS[base];"
       f"[base][2]overlay=0:0:shortest=0,format=yuv420p[v];"
       f"[1]adelay=600|600,apad=whole_dur={d}[a]",
       '-map', '[v]', '-map', '[a]', '-t', f'{d:.3f}', '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac', '-ar', '48000', '-ac', '2', out)
    return out

def xfade_all(clips, out):
    """Chain every clip with a crossfade (video) and acrossfade (audio)."""
    ds = [dur(c) for c in clips]
    inputs = sum((['-i', c] for c in clips), [])
    fc, v, a, t = [], '[0:v]', '[0:a]', ds[0]
    for i in range(1, len(clips)):
        off = t - XF
        trans = 'fade' if i % 3 else 'smoothleft'
        fc.append(f"{v}[{i}:v]xfade=transition={trans}:duration={XF}:offset={off:.3f}[v{i}]")
        fc.append(f"{a}[{i}:a]acrossfade=d={XF}[a{i}]")
        v, a, t = f'[v{i}]', f'[a{i}]', t + ds[i] - XF
    ff(*inputs, '-filter_complex', ';'.join(fc), '-map', v, '-map', a,
       '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
       '-movflags', '+faststart', out)
    return t

def main():
    plan = [('slide', 'title'), ('slide', 'problem'), ('slide', 'solution'), ('slide', 'arch'), ('slide', 'different'),
            ('slide', 'taskA'), ('task', 'A', 'Task A · inline edit · per-hunk review · verify: FLASK_DEBUG=off prints False'),
            ('slide', 'taskB'), ('task', 'B', 'Task B · agent mode · no files named · Context Ledger · tests gate the review'),
            ('slide', 'taskC'), ('task', 'C', 'Task C · invalid primary key · automatic fallback · git status clean'),
            ('slide', 'outro')]
    clips = []
    for p in plan:
        if p[0] == 'slide':
            print('slide', p[1]); clips.append(slide_clip(p[1], os.path.join(B, f'clip-{p[1]}.mp4')))
        else:
            print('task', p[1]); clips.append(task_clip(p[1], p[2], os.path.join(B, f'clip-task{p[1]}.mp4')))
    out = os.path.join(B, 'cartograph-demo.mp4')
    total = xfade_all(clips, out)
    print(f'\n{out}\nlength {int(total // 60)}:{total % 60:04.1f}' + ('  ⚠ over 4:00, trim the recordings in recordings/edits.json' if total > 240 else '  (within the 4:00 limit)'))

if __name__ == '__main__':
    sys.exit(main())

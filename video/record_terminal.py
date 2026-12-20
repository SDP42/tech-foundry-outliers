#!/usr/bin/env python3
"""
Records video/terminal-demo.sh as it really runs, then renders it to video.

  python3 video/record_terminal.py <flask>            record + render -> video/build/terminal-demo.mp4
  python3 video/record_terminal.py --render           render the last recording again

The script runs in a pseudo-terminal and every byte is stored with its real time. Only silent waits longer
than MAX_GAP are shortened, with a label on screen; the footer always shows the real elapsed time.
Needs: pip install pyte pillow fonttools, plus ffmpeg.
"""
import fcntl, json, os, pty, re, struct, subprocess, sys, termios, time

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')
CAST, OUT = os.path.join(BUILD, 'terminal.json'), os.path.join(BUILD, 'terminal-demo.mp4')
COLS, ROWS, W, H, FPS, MAX_GAP = 128, 31, 1920, 1080, 15, 1.5
HOLD = re.compile(r'\x1b\]777;([\d.]+)\x07')

def record(flask):
    pid, fd = pty.fork()
    if pid == 0:
        os.environ.update(TERM='xterm-256color', COLUMNS=str(COLS), LINES=str(ROWS))
        time.sleep(.2)
        os.execvp('bash', ['bash', os.path.join(HERE, 'terminal-demo.sh'), flask])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', ROWS, COLS, 0, 0))
    events, t0 = [], time.time()
    while True:
        try: data = os.read(fd, 65536)
        except OSError: break
        if not data: break
        events.append([time.time() - t0, data.hex()])
        sys.stdout.buffer.write(data); sys.stdout.flush()
    code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    json.dump(events, open(CAST, 'w'))
    if code: sys.exit(f'\nThe demo failed (exit {code}); nothing was rendered.')

def timeline():
    """[(video time, real time, text, skipped seconds before it)]"""
    import codecs
    dec = codecs.getincrementaldecoder('utf-8')('replace')
    out, video, last, hold = [], 0.0, 0.0, 0.0
    for real, data in json.load(open(CAST)):
        gap = real - last
        shown = min(gap, MAX_GAP)
        out.append((video + hold, video + hold + shown, real, dec.decode(bytes.fromhex(data)), gap - shown))
        video, last, hold = video + hold + shown, real, 0.0
        hold = sum(float(x) for x in HOLD.findall(out[-1][3]))
    return out, video + hold

def render():
    import pyte
    from fontTools.ttLib import TTCollection
    from PIL import Image, ImageDraw, ImageFont
    size, menlo, uni = 24, '/System/Library/Fonts/Menlo.ttc', '/System/Library/Fonts/Supplemental/Arial Unicode.ttf'
    regular, bold, wide, small = ImageFont.truetype(menlo, size), ImageFont.truetype(menlo, size, index=1), ImageFont.truetype(uni, size), ImageFont.truetype(menlo, 22)
    known = TTCollection(menlo).fonts[0].getBestCmap()
    cw, lh, x0, y0 = regular.getlength('M'), 32, 36, 22
    bg, fg = (22, 29, 25), (236, 233, 220)
    colors = {'default': fg, 'black': (90, 100, 94), 'red': (255, 138, 122), 'green': (143, 211, 165), 'brown': (255, 178, 107), 'yellow': (255, 178, 107),
              'blue': (140, 180, 255), 'magenta': (220, 160, 230), 'cyan': (130, 205, 205), 'white': fg}
    screen = pyte.Screen(COLS, ROWS); stream = pyte.Stream(screen)

    def draw(real, skipped):
        im = Image.new('RGB', (W, H), bg); d = ImageDraw.Draw(im)
        for y in range(ROWS):
            for x, ch in screen.buffer[y].items():
                if ch.data.strip():
                    font = (bold if ch.bold else regular) if all(ord(c) in known for c in ch.data) else wide
                    d.text((x0 + x * cw, y0 + y * lh), ch.data, font=font, fill=colors.get(ch.fg, fg))
        d.rectangle((0, H - 56, W, H), fill=(34, 44, 38))
        d.text((x0, H - 42), screen.title, font=small, fill=colors['yellow'])
        clock = f'real time {int(real // 60)}:{int(real % 60):02d}'
        d.text((W - x0 - small.getlength(clock), H - 42), clock, font=small, fill=fg)
        if skipped > .5:
            note = f'waiting for the model: {skipped:.0f} s cut'
            d.text(((W - small.getlength(note)) / 2, H - 42), note, font=small, fill=colors['cyan'])
        return im.tobytes()

    events, total = timeline()
    ff = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                           '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT], stdin=subprocess.PIPE)
    i, real, key, frame, starts = 0, 0.0, None, b'', []
    for n in range(int(total * FPS) + 1):
        t = n / FPS
        while i < len(events) and events[i][1] <= t:
            before = screen.title
            stream.feed(HOLD.sub('', events[i][3])); real = events[i][2]; i += 1
            if screen.title != before: starts.append((t, screen.title))
        skipped = events[i][4] if i < len(events) and events[i][0] <= t else 0
        if key != (i, round(skipped)): key, frame = (i, round(skipped)), draw(real, skipped)
        ff.stdin.write(frame)
    ff.stdin.close()
    if ff.wait(): sys.exit('ffmpeg failed')
    print(f'\n{OUT}\nlength {int(total // 60)}:{total % 60:04.1f}' + ('  (over the 4:00 limit)' if total > 240 else ''))
    for t, name in starts: print(f'  {int(t // 60)}:{int(t % 60):02d}  {name}')

if __name__ == '__main__':
    os.makedirs(BUILD, exist_ok=True)
    if sys.argv[1:] != ['--render']: record(sys.argv[1])
    render()

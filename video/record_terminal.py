#!/usr/bin/env python3
"""
Records video/terminal-demo.sh as it really runs: the script runs in a pseudo-terminal and every byte is
stored with its real time in video/build/terminal.json. make_video.py turns that into video.

  python3 video/record_terminal.py <flask>
"""
import fcntl, json, os, pty, re, struct, sys, termios, time

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')
CAST = os.path.join(BUILD, 'terminal.json')
COLS, ROWS, W, H, MAX_GAP = 128, 31, 1920, 1080, 1.5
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

class Terminal:
    """A terminal screen that can be drawn as a 1080p frame, with a caption line and a status bar under it."""
    def __init__(self):
        import pyte
        from fontTools.ttLib import TTCollection
        from PIL import Image, ImageDraw, ImageFont
        self.Image, self.ImageDraw = Image, ImageDraw
        size, menlo, uni = 23, '/System/Library/Fonts/Menlo.ttc', '/System/Library/Fonts/Supplemental/Arial Unicode.ttf'
        self.regular, self.bold, self.wide = ImageFont.truetype(menlo, size), ImageFont.truetype(menlo, size, index=1), ImageFont.truetype(uni, size)
        self.small, self.big = ImageFont.truetype(menlo, 21), ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 30)
        self.known = TTCollection(menlo).fonts[0].getBestCmap()
        self.cw = self.regular.getlength('M')
        self.screen = pyte.Screen(COLS, ROWS); self.stream = pyte.Stream(self.screen)
        fg = (240, 234, 216)
        self.colors = {'default': fg, 'black': (110, 125, 120), 'red': (255, 138, 122), 'green': (127, 214, 162), 'brown': (255, 178, 107), 'yellow': (255, 178, 107),
                       'blue': (140, 180, 255), 'magenta': (220, 160, 230), 'cyan': (130, 205, 205), 'white': fg}

    def feed(self, text): self.stream.feed(HOLD.sub('', text))

    def draw(self, real, note='', caption=''):
        im = self.Image.new('RGB', (W, H), (16, 25, 27)); d = self.ImageDraw.Draw(im)
        x0, y0, lh, fg = (W - COLS * self.cw) / 2, 20, 30, self.colors['default']
        for y in range(ROWS):
            for x, ch in self.screen.buffer[y].items():
                if ch.data.strip():
                    font = (self.bold if ch.bold else self.regular) if all(ord(c) in self.known for c in ch.data) else self.wide
                    d.text((x0 + x * self.cw, y0 + y * lh), ch.data, font=font, fill=self.colors.get(ch.fg, fg))
        if caption: d.text((W / 2, H - 82), caption, font=self.big, fill=(255, 255, 255), anchor='mm')
        d.rectangle((0, H - 50, W, H), fill=(27, 42, 45))
        d.text((40, H - 25), self.screen.title, font=self.small, fill=self.colors['yellow'], anchor='lm')
        d.text((W / 2, H - 25), note, font=self.small, fill=self.colors['cyan'], anchor='mm')
        d.text((W - 40, H - 25), f'real time {int(real // 60)}:{int(real % 60):02d}', font=self.small, fill=fg, anchor='rm')
        return im.tobytes()

if __name__ == '__main__':
    os.makedirs(BUILD, exist_ok=True)
    record(sys.argv[1])

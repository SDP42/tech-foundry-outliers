"""Builds Cartograph-report.pdf: text pages printed by Chrome, laid over the landing page's map.

    python docs/report/make_report.py      (needs Chrome, pypdf and poppler's pdftotext)
"""
import html, pathlib, re, subprocess, tempfile
from pypdf import PdfReader, PdfWriter

HERE = pathlib.Path(__file__).resolve().parent
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
TMP = pathlib.Path(tempfile.mkdtemp())
SRC = (HERE / 'report.html').read_text()
TITLES = [html.unescape(t) for t in re.findall(r'<h2 data-n>(.*?)</h2>', SRC)]


def pdf(markup, name):
    page = HERE / f'.{name}.html'  # next to img/ so relative pictures load
    page.write_text(markup)
    out = TMP / f'{name}.pdf'
    try:
        subprocess.run([CHROME, '--headless=new', f'--user-data-dir={TMP}/chrome', '--no-pdf-header-footer',
                        '--generate-pdf-document-outline', f'--print-to-pdf={out}', page.as_uri()], check=True, capture_output=True, timeout=90)
    finally:
        page.unlink()
    return out


def section_pages(path):
    text = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True, check=True).stdout.split('\f')
    found = {}
    for n, title in enumerate(TITLES, 1):
        for i, page in enumerate(text, 1):
            if i > 1 and re.search(rf'^\s*{n}\s+{re.escape(title)}\s*$', page, re.M):
                found[n] = i
                break
    missing = set(range(1, len(TITLES) + 1)) - set(found)
    assert not missing, f'headings not found: {missing}'
    return found


pages = section_pages(pdf(SRC, 'draft'))
text = pdf(SRC.replace('<script>', f'<script>window.PAGES={pages};', 1), 'text')
assert section_pages(text) == pages
reader = PdfReader(text)

# Background: the landing page's 3D map, a different scene on each page, with its navigation bar.
sheets = []
for i in range(len(reader.pages)):
    if i == 0:
        sheets.append('<section class="cover"><img src="img/map5.jpg"></section>')
        continue
    section = max((n for n, p in pages.items() if p <= i + 1), default=1)
    sheets.append(f'''<section><img src="img/map{(i - 1) % 6}.jpg"><div class="veil"></div>
      <nav><svg viewBox="0 0 24 24"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></svg><b>Cartograph</b><span>{TITLES[section - 1]}</span></nav>
      <footer><span>Team Outliers · TM-99579091C59</span><span>{i + 1}</span></footer></section>''')
ground = pdf('''<meta charset="utf-8"><style>@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact}body{margin:0}
section{position:relative;width:210mm;height:297mm;background:#10191b;overflow:hidden;break-after:page;color:#b9c4bf;font:11pt 'Times New Roman'}
section:last-child{break-after:auto}
img{position:absolute;left:0;top:46mm;width:210mm;height:297mm;object-fit:cover;object-position:top}.cover img{top:76mm}
section:nth-child(odd):not(.cover) img{top:8mm}
.veil{position:absolute;inset:0;background:rgba(16,25,27,.80)}
nav{position:absolute;left:0;right:0;top:0;height:17mm;padding:0 20mm;display:flex;gap:3mm;align-items:center;background:#10191b;border-bottom:1px solid #33464a}
nav svg{width:6.5mm;fill:none;stroke:#ff8a4c;stroke-width:1.8;stroke-linejoin:round}nav b{color:#f0ead8;font-size:14pt}nav span{margin-left:auto}
footer{position:absolute;left:20mm;right:20mm;bottom:8mm;padding-top:2.5mm;border-top:1px solid #33464a;display:flex;justify-content:space-between}</style>''' + ''.join(sheets), 'ground')

back = PdfReader(ground)
assert len(back.pages) == len(reader.pages)
out = PdfWriter(clone_from=reader)
for page, under in zip(out.pages, back.pages):
    page.merge_page(under, over=False)
out.compress_identical_objects()
out.add_metadata({'/Title': 'Cartograph: project report', '/Author': 'Team Outliers'})
target = HERE / 'Cartograph-report.pdf'
out.write(target)
print(target, len(reader.pages), 'pages', round(target.stat().st_size / 1e6, 1), 'MB', pages)

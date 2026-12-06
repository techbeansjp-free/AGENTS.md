"""Extra negative fixture added after the first run (#2156 stage 3): a DOCX zip
bomb whose headers *understate* the decompressed size (200 MiB actual, 1000
bytes declared), to check that the entry cap is enforced on bytes actually read,
not only on the declared size.  usage: python -I gen_extra.py /fx/neg
"""
import io, struct, sys, zipfile
from pathlib import Path
from docx import Document

out = Path(sys.argv[1])
d = Document(); d.add_paragraph("placeholder")
b = io.BytesIO(); d.save(b)
src = zipfile.ZipFile(b)
W = (b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'
     + b"A" * (200 << 20) + b"</w:t></w:r></w:p></w:body></w:document>")
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for n in src.namelist():
        z.writestr(zipfile.ZipInfo(n, date_time=(2026, 12, 7, 0, 0, 0)), W if n == "word/document.xml" else src.read(n),
                   compress_type=zipfile.ZIP_DEFLATED)
data = bytearray(buf.getvalue())
name = b"word/document.xml"
patched = 0
i = 0
while True:
    i = data.find(b"PK\x03\x04", i)
    if i < 0: break
    nlen = struct.unpack_from("<H", data, i + 26)[0]
    if data[i + 30:i + 30 + nlen] == name:
        struct.pack_into("<I", data, i + 22, 1000); patched += 1
    i += 4
i = 0
while True:
    i = data.find(b"PK\x01\x02", i)
    if i < 0: break
    nlen = struct.unpack_from("<H", data, i + 28)[0]
    if data[i + 46:i + 46 + nlen] == name:
        struct.pack_into("<I", data, i + 24, 1000); patched += 1
    i += 4
assert patched == 2, patched
(out / "n18_docx_zipbomb_lying_size.docx").write_bytes(bytes(data))
print("n18_docx_zipbomb_lying_size.docx", len(data))

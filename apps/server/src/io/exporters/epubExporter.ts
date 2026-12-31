import JSZip from 'jszip';
import { randomUUID } from 'node:crypto';
import { resolveExportChapters, type ExportBookData } from './types.js';

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function buildEpubExport(book: ExportBookData): Promise<Buffer> {
  const chapters = resolveExportChapters(book);
  const zip = new JSZip();
  const bookUuid = `urn:uuid:${randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const titleEsc = escapeXml(book.title.normalize('NFC'));
  const authorEsc = escapeXml((book.author || 'Không rõ').normalize('NFC'));

  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  );

  zip.file(
    'OEBPS/style.css',
    `body { font-family: serif; line-height: 1.7; margin: 1.2em; }
h1 { font-size: 1.4em; margin-bottom: 1em; }
p { text-indent: 1.5em; margin: 0.5em 0; text-align: justify; }
nav ol { line-height: 1.8; }`,
  );

  const manifestItems: string[] = [
    `<item id="style" href="style.css" media-type="text/css"/>`,
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
  ];
  const spineItems: string[] = [];
  if (book.includeToc) {
    spineItems.push(`<itemref idref="nav"/>`);
  }

  const navLis: string[] = [];
  const ncxNavPoints: string[] = [];

  chapters.forEach((ch, idx) => {
    const num = idx + 1;
    const id = `ch-${num}`;
    const fileName = `chapter-${String(num).padStart(4, '0')}.xhtml`;
    const headingEsc = escapeXml(ch.heading);
    const bodyHtml = ch.paragraphs.map((p) => `  <p>${escapeXml(p)}</p>`).join('\n');

    manifestItems.push(`<item id="${id}" href="${fileName}" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="${id}"/>`);
    navLis.push(`      <li><a href="${fileName}">${headingEsc}</a></li>`);
    ncxNavPoints.push(`    <navPoint id="np-${num}" playOrder="${num}">
      <navLabel><text>${headingEsc}</text></navLabel>
      <content src="${fileName}"/>
    </navPoint>`);

    zip.file(
      `OEBPS/${fileName}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="vi" lang="vi">
<head>
  <meta charset="UTF-8"/>
  <title>${headingEsc}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1>${headingEsc}</h1>
${bodyHtml}
</body>
</html>`,
    );
  });

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="vi" lang="vi">
<head>
  <meta charset="UTF-8"/>
  <title>Mục lục</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Mục lục — ${titleEsc}</h1>
    <ol>
${navLis.join('\n')}
    </ol>
  </nav>
</body>
</html>`,
  );

  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${bookUuid}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${titleEsc}</text></docTitle>
  <navMap>
${ncxNavPoints.join('\n')}
  </navMap>
</ncx>`,
  );

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="vi">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${bookUuid}</dc:identifier>
    <dc:title>${titleEsc}</dc:title>
    <dc:creator>${authorEsc}</dc:creator>
    <dc:language>vi</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>`,
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

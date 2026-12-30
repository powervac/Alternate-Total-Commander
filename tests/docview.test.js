'use strict';
// Documents in the viewer (src/main/docview.js): small documents made here, the HTML that comes out. Every text must be escaped.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { folder, zip } = require('./helpers/files');
const { render, parseXml } = require('../src/main/docview');

const PNG = Buffer.from('iVBORw0KGgo=', 'base64');
/** renders a document of these parts */
async function show(ext, parts) {
  const d = folder({ ['x.' + ext]: Buffer.isBuffer(parts) || typeof parts === 'string' ? parts : await zip(parts) });
  const r = await render(path.join(d, 'x.' + ext), ext);
  if (r.error) throw new Error(r.error);
  return r.html;
}
const rels = (o) => `<Relationships>${Object.entries(o).map(([id, t]) => `<Relationship Id="${id}" Target="${t}"/>`).join('')}</Relationships>`;
const word = (body, more = {}) => show('docx', { 'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`, ...more });
const inDoc = (html) => html.replace(/^<div class="d-doc">|<\/div>$/g, '');

describe('XML', () => {
  it('attributes, entities, CDATA, comments, a closing tag too many', () => {
    const r = parseXml(`<!DOCTYPE x><a q="1 &lt; 2" p='&#65;&#x42;'><!-- no --><b/><![CDATA[<raw>]]>x &amp; &nope; &#0;</a></a><c>z</c>`);
    assert.deepEqual(r.kids[0].attrs, { q: '1 < 2', p: 'AB' });
    assert.deepEqual(r.kids[0].kids.map((k) => k.text || k.name), ['b', '<raw>', 'x & &nope; ']);
    assert.equal(r.kids[1].name, 'c');
  });
});

describe('docx', () => {
  const p = (inner, ppr = '') => `<w:p>${ppr && `<w:pPr>${ppr}</w:pPr>`}<w:r><w:t>${inner}</w:t></w:r></w:p>`;
  it('the formatting of the letters', async () => {
    const r = (rpr) => `<w:r><w:rPr>${rpr}</w:rPr><w:t>x</w:t></w:r>`;
    const html = await word(`<w:p>${[['<w:b/>'], ['<w:b w:val="0"/>'], ['<w:i/>'], ['<w:u w:val="single"/>'], ['<w:u w:val="none"/>'], ['<w:strike/>'], ['<w:vertAlign w:val="superscript"/>'], ['<w:vertAlign w:val="subscript"/>'], ['<w:color w:val="FF0000"/>'], ['<w:color w:val="auto"/>']].map(([x]) => r(x)).join('')}</w:p>`);
    assert.equal(inDoc(html), '<p><b>x</b>x<i>x</i><u>x</u>x<s>x</s><sup>x</sup><sub>x</sub><span style="color:#FF0000">x</span>x</p>');
  });
  it('headings, lists, alignment, an empty line, text that looks like HTML', async () => {
    const styles = '<w:styles><w:style w:styleId="a1"><w:name w:val="heading 2"/></w:style><w:style w:styleId="t"><w:name w:val="Title"/></w:style><w:style w:styleId="s"><w:name w:val="Subtitle"/></w:style><w:style w:styleId="none"/></w:styles>';
    const html = await word([p('H', '<w:pStyle w:val="a1"/>'), p('H9', '<w:pStyle w:val="Heading9"/>'), p('T', '<w:pStyle w:val="t"/>'), p('S', '<w:pStyle w:val="s"/>'),
      p('c', '<w:jc w:val="center"/>'), p('r', '<w:jc w:val="right"/>'), p('l', '<w:numPr><w:ilvl w:val="1"/></w:numPr>'), p('l', '<w:numPr/><w:jc w:val="center"/>'), p('l', '<w:numPr/><w:jc w:val="right"/>'),
      '<w:p/>', p('&lt;script&gt;')].join(''), { 'word/styles.xml': styles });
    const dot = '<span class="d-bullet">&bull;</span> l';
    assert.equal(inDoc(html), '<h2>H</h2><h6>H9</h6><h1>T</h1><h2>S</h2><p style="text-align:center">c</p><p style="text-align:right">r</p>'
      + `<p style="margin-left:44px">${dot}</p><p style="margin-left:22px;text-align:center">${dot}</p><p style="margin-left:22px;text-align:right">${dot}</p><p class="d-empty">&nbsp;</p><p>&lt;script&gt;</p>`);
  });
  it('tables, tabs, line breaks, links, fields, content controls', async () => {
    const html = await word('<w:tbl><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
      + '<w:sdt><w:sdtContent><w:p><w:hyperlink><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:cr/></w:r></w:hyperlink><w:fldSimple><w:r><w:t>7</w:t></w:r></w:fldSimple><w:r/></w:p></w:sdtContent></w:sdt><w:sdt><w:p><w:r><w:t>q</w:t></w:r></w:p></w:sdt>');
    assert.equal(inDoc(html), '<table class="d-table"><tr><td><p>1</p></td></tr></table><p>a&emsp;b<br><br>7</p><p>q</p>');
  });
  it('pictures: shown once read, a note for what cannot be shown', async () => {
    const pic = (id) => `<w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r>`;
    const html = await word(`<w:p>${['a', 'a', 'b', 'svg', 'gone', 'none'].map(pic).join('')}<w:r><w:pict><v:imagedata r:id="a"/></w:pict></w:r></w:p>`, {
      'word/_rels/document.xml.rels': rels({ a: 'media/i.png', b: '/word/./x/../media/big.jpg', svg: 'media/i.svg', gone: 'media/gone.png' }), 'word/media/i.png': PNG, 'word/media/i.svg': '<svg/>', 'word/media/big.jpg': Buffer.alloc(7 * 1024 * 1024) });
    const img = `<img src="data:image/png;base64,${PNG.toString('base64')}" alt="">`;
    const note = '<span class="d-note">[image]</span>';
    assert.equal(inDoc(html), `<p>${img}${img}${note}${note}${note}${img}</p>`);
  });
  it('without a body; without its main part; a part that is too large; no zip', async () => {
    assert.equal(await show('docx', { 'word/document.xml': '<w:p><w:r><w:t>x</w:t></w:r></w:p>' }), '<div class="d-doc"><p>x</p></div>');
    await assert.rejects(show('docx', { a: 'b' }), /document\.xml is missing/);
    await assert.rejects(show('docx', { 'word/document.xml': Buffer.alloc(41 * 1024 * 1024) }), /too large/);
    await assert.rejects(show('docx', 'no zip'), /Cannot read this document/);
    assert.deepEqual(await render('x', 'exe'), { error: 'unsupported document type' });
    assert.deepEqual(await render('x'), { error: 'unsupported document type' });
  });
});

describe('xlsx', () => {
  const book = (sheets, more = {}) => show('xlsx', { 'xl/workbook.xml': `<workbook><sheets>${sheets.map((_s, i) => `<sheet name="S&amp;${i + 1}" r:id="r${i + 1}"/>`).join('')}<sheet r:id="none"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(Object.fromEntries(sheets.map((_s, i) => ['r' + (i + 1), `worksheets/s${i + 1}.xml`]))), ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/s${i + 1}.xml`, `<worksheet><sheetData>${s}</sheetData></worksheet>`])), ...more });
  it('cells of every type at their places', async () => {
    const html = await book(['<row r="2"><c r="B2"><v>1.10000000000001</v></c><c r="C2" t="s"><v>0</v></c><c r="D2" t="s"><v>9</v></c><c r="AA2" t="b"><v>1</v></c><c r="AB2" t="b"><v>0</v></c><c r="ZZ2"><v>1</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>in</t></is></c><c r="B3" t="str"><v>&lt;f&gt;</v></c><c r="C3"><v>7</v></c><c r="D3"><v>oh</v></c></row>', ''],
      { 'xl/sharedStrings.xml': '<sst><si><r><t>sh</t></r><r><t>ared</t></r></si></sst>' });
    assert.match(html, /<h3>S&amp;1<\/h3>/);
    assert.match(html, /<th>Z<\/th><th>AA<\/th><th>AB<\/th><\/tr>/);
    assert.match(html, /<tr><th>2<\/th><td><\/td><td class="n">1.1<\/td><td>shared<\/td><td><\/td>(<td><\/td>){22}<td>TRUE<\/td><td>FALSE<\/td><\/tr>/);
    assert.match(html, /<tr><th>3<\/th><td>in<\/td><td>&lt;f&gt;<\/td><td class="n">7<\/td><td class="n">oh<\/td>/);
    assert.match(html, /<h3>S&amp;2<\/h3><p class="d-note">\(empty\)<\/p><h3>Sheet<\/h3><p class="d-note">\(empty\)<\/p>/);
  });
  it('cells and rows without an address stand one after the other', async () => {
    assert.match(await book(['<row><c><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c></row>']), /<tr><th>1<\/th><td class="n">1<\/td><td class="n">2<\/td><\/tr><tr><th>2<\/th><td class="n">3<\/td>/);
  });
  it('a long sheet is cut; no workbook', async () => {
    assert.match(await book(['<row><c r="A"><v>1</v></c></row>'.repeat(1001)]), /only the first 1000 rows are shown/);
    await assert.rejects(show('xlsx', { a: '' }), /workbook\.xml is missing/);
  });
});

describe('pptx', () => {
  it('slides in the order of their numbers, titles, bullets, tables, pictures', async () => {
    const sp = (type, ...texts) => `<p:sp><p:nvPr><p:ph${type ? ` type="${type}"` : ''}/></p:nvPr>${texts.join('')}</p:sp>`;
    const para = (t, b) => `<a:p>${b ? '<a:pPr><a:buChar/></a:pPr>' : ''}<a:r><a:t>${t}</a:t></a:r></a:p>`;
    const html = await show('pptx', {
      'ppt/slides/slide10.xml': sp('', para('last')), 'ppt/slides/slide2.xml': sp('ctrTitle', para('T')) + sp('', para('b', true), para('n'), para(' ')) + '<a:tbl><a:tr><a:tc><a:t>1</a:t></a:tc></a:tr></a:tbl><a:blip r:embed="i"/><a:blip r:embed="no"/><a:blip r:embed="g"/>',
      'ppt/slides/_rels/slide2.xml.rels': rels({ i: '../media/i.gif', g: '../media/gone.gif' }), 'ppt/media/i.gif': PNG });
    assert.equal(html, `<div class="d-pptx"><section class="d-slide"><div class="d-slide-n">Slide 1</div><h2>T</h2><p>&bull; b</p><p>n</p><table class="d-table"><tr><td>1</td></tr></table><img src="data:image/gif;base64,${PNG.toString('base64')}" alt=""></section>`
      + '<section class="d-slide"><div class="d-slide-n">Slide 2</div><p>last</p></section></div>');
    await assert.rejects(show('pptx', { a: '' }), /no slides/);
  });
});

describe('OpenDocument', () => {
  const odf = (ext, body) => show(ext, { 'content.xml': `<office:document-content>${body}</office:document-content>` });
  it('odt', async () => {
    const html = await odf('odt', '<office:text><text:h text:outline-level="9">H</text:h><text:h>I</text:h><text:p>a<text:s text:c="2"/><text:s/>b<text:tab/><text:line-break/><text:span>c</text:span><text:a>d</text:a><text:note/></text:p><text:p/>'
      + '<text:list><text:list-item><text:p>l</text:p></text:list-item></text:list><table:table><table:table-row><table:table-cell><text:p>t</text:p></table:table-cell></table:table-row></table:table><text:section><text:p>s</text:p></text:section></office:text>');
    assert.equal(inDoc(html), '<h6>H</h6><h1>I</h1><p>a&nbsp;&nbsp;&nbsp;b&emsp;<br>cd</p><p class="d-empty">&nbsp;</p><p style="margin-left:22px"><span class="d-bullet">&bull;</span> l</p><table class="d-table"><tr><td><p>t</p></td></tr></table><p>s</p>');
    assert.equal(await odf('odt', ''), '<div class="d-doc"></div>');
    await assert.rejects(show('odt', { a: '' }), /content\.xml is missing/);
  });
  it('ods: numbers, repeated cells, empty rows, a long table', async () => {
    const cell = (t, a = '') => `<table:table-cell ${a}><text:p>${t}</text:p></table:table-cell>`;
    const row = (...c) => `<table:table-row>${c.join('')}</table:table-row>`;
    const html = await odf('ods', `<table:table table:name="N">${row(cell('1', 'office:value-type="float"'), cell('2%', 'office:value-type="percentage"'), cell('3$', 'office:value-type="currency"'), cell('r', 'table:number-columns-repeated="2"'), '<table:table-cell table:number-columns-repeated="1000"/>')}${row('<table:table-cell/>')}</table:table><table:table>${row(cell('x')).repeat(1002)}</table:table>`);
    assert.match(html, /^<div class="d-xlsx"><h3>N<\/h3><table class="d-grid"><tr><td class="n">1<\/td><td class="n">2%<\/td><td class="n">3\$<\/td><td>r<\/td><td>r<\/td><\/tr><\/table><h3>Sheet<\/h3>/);
    assert.equal(html.match(/<td>x<\/td>/g).length, 1000);
    assert.match(html, /only the first rows are shown/);
  });
  it('odp', async () => {
    assert.equal(await odf('odp', '<draw:page><text:p>a</text:p><text:p/></draw:page><draw:page/>'), '<div class="d-pptx"><section class="d-slide"><div class="d-slide-n">Slide 1</div><p>a</p></section><section class="d-slide"><div class="d-slide-n">Slide 2</div></section></div>');
  });
});

describe('rtf and doc', () => {
  const NOTE = /<p class="d-note">Shown as plain text.*$/;
  const rtf = async (s) => inDoc(await show('rtf', s)).replace(NOTE, '');
  it('text, signs, code pages', async () => {
    assert.equal(await rtf(String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl{\f0 Arial;}}{\*\gen x{y}}\b \'cf\'f0\'zz\{a\}\\\par b\line\tab c\~d\-e\_f\emdash\endash\bullet\lquote\rquote\ldblquote\rdblquote\sect\page g}`),
      '<p>Пр{a}\\</p><p>b</p><p>\tc\u00a0de-f—–•‘’“”</p><p class="d-empty">&nbsp;</p><p>g</p>');
    assert.equal(await rtf(String.raw`{\rtf1\mac \'8a}`), '<p>ä</p>');
    assert.equal(await rtf(String.raw`{\rtf1\ansicpg99999 \'e4{\pict 0a0b{\u1 }\{\~\_\'41}x\cell y\row}` + '\r\n'), '<p>äx\ty</p><p class="d-empty">&nbsp;</p>');
  });
  it('Unicode letters with their replacements', async () => {
    assert.equal(await rtf(String.raw`{\rtf1 \u1055?\uc2\u1088\'3f\'3fa\uc0\u-10179 \u-8704 {\uc1\u1078?}\u1079}`), '<p>Прa😀жз</p>');
    assert.equal(await rtf('{\\rtf1 a}}}b\\'), '<p>ab</p>');
  });
  it('an old .doc: heading, text, footnotes', async () => {
    const at = require.resolve('word-extractor');
    const old = require.cache[at];
    const say = (h, b, f) => { require.cache[at] = { id: at, filename: at, loaded: true, exports: class { async extract() { return { getHeaders: () => h, getBody: () => b, getFootnotes: () => f }; } } }; };
    try {
      say('h1\nh2', 'a\r\n\n<b>', 'note');
      assert.equal((await show('doc', 'x')).replace(NOTE, ''), '<div class="d-doc"><div class="d-note">h1<br>h2</div><p>a</p><p class="d-empty">&nbsp;</p><p>&lt;b&gt;</p><hr><p>note</p>');
      say(undefined, undefined, undefined);
      assert.match(await show('doc', 'x'), /^<div class="d-doc"><p class="d-empty">&nbsp;<\/p><p class="d-note">/);
    } finally { if (old) require.cache[at] = old; else delete require.cache[at]; }
  });
  it('a .doc that is RTF, a docx, or nothing at all', async () => {
    assert.match(await show('doc', '{\\rtf1 hello}'), /<p>hello<\/p>/);
    assert.match(await show('doc', { 'word/document.xml': '<w:body><w:p><w:r><w:t>zip</w:t></w:r></w:p></w:body>' }), /<p>zip<\/p>/);
    await assert.rejects(show('doc', 'plain'), /Cannot read this document/);
    assert.match(await show('rtf', 'plain'), /<p>plain<\/p>/);
  });
});

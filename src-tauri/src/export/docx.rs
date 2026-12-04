//! Word (.docx) export written directly as OOXML: right-to-left paragraphs and tables, Persian
//! (complex-script) font and size, mixed Persian / English runs split by direction.

use std::io::Write;
use std::path::Path;

use serde::Deserialize;
use zip::CompressionMethod;
use zip::write::SimpleFileOptions;

use super::rtl;

/// Neutral document model sent by the UI (built from what the user sees and may have edited).
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Block {
    P(Para),
    Pre(Pre),
    Hr,
    Table(Table),
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Para {
    pub runs: Vec<Run>,
    pub rtl: bool,
    /// 1..6, 0 = body text
    pub heading: u8,
    /// List marker such as "•" or "۱." ("" = not a list item)
    pub marker: String,
    /// Nesting level (lists, quotes)
    pub level: u8,
    pub quote: bool,
    pub center: bool,
    /// No extra space after (list items)
    pub tight: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Run {
    pub text: String,
    pub b: bool,
    pub i: bool,
    pub u: bool,
    pub s: bool,
    pub code: bool,
    pub sup: bool,
    pub sub: bool,
    pub href: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Pre {
    pub text: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Table {
    pub rtl: bool,
    pub header: bool,
    /// rows -> cells -> paragraphs
    pub rows: Vec<Vec<Vec<Para>>>,
}

pub struct DocxOptions {
    /// Persian (complex-script) font, e.g. "B Nazanin"
    pub font: String,
    /// Persian font size in points
    pub size: f32,
    pub justify: bool,
    pub title: String,
}

const NS_W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const LATIN_FONT: &str = "Times New Roman";
const MONO_FONT: &str = "Consolas";
/// A4 width minus 2.5 cm margins, in twips
const TEXT_WIDTH: u32 = 11906 - 2 * 1417;

fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\t' | '\n' | '\r' => out.push(c),
            c if (c as u32) < 0x20 || c == '\u{FFFE}' || c == '\u{FFFF}' => {}
            c => out.push(c),
        }
    }
    out
}

fn half_points(pt: f32) -> u32 {
    (pt * 2.0).round().max(2.0) as u32
}

struct Writer<'a> {
    body: String,
    links: Vec<String>,
    opts: &'a DocxOptions,
}

impl Writer<'_> {
    fn link_id(&mut self, url: &str) -> String {
        self.links.push(url.to_string());
        format!("rIdL{}", self.links.len())
    }

    /// `<w:t>` / `<w:br/>` / `<w:tab/>` for a piece of text.
    fn text_xml(text: &str) -> String {
        let mut out = String::new();
        let mut buf = String::new();
        let flush = |buf: &mut String, out: &mut String| {
            if !buf.is_empty() {
                out.push_str(&format!(r#"<w:t xml:space="preserve">{}</w:t>"#, esc(buf)));
                buf.clear();
            }
        };
        for c in text.chars() {
            match c {
                '\n' => {
                    flush(&mut buf, &mut out);
                    out.push_str("<w:br/>");
                }
                '\t' => {
                    flush(&mut buf, &mut out);
                    out.push_str("<w:tab/>");
                }
                '\r' => {}
                c => buf.push(c),
            }
        }
        flush(&mut buf, &mut out);
        out
    }

    fn run_xml(&self, text: &str, run: &Run, rtl_dir: bool, link: bool) -> String {
        let mut rpr = String::new();
        if link {
            rpr.push_str(r#"<w:rStyle w:val="Hyperlink"/>"#);
        }
        if run.code {
            rpr.push_str(&format!(r#"<w:rFonts w:ascii="{MONO_FONT}" w:hAnsi="{MONO_FONT}" w:cs="{MONO_FONT}"/>"#));
        }
        if run.b {
            rpr.push_str("<w:b/><w:bCs/>");
        }
        if run.i {
            rpr.push_str("<w:i/><w:iCs/>");
        }
        if run.s {
            rpr.push_str("<w:strike/>");
        }
        if run.code {
            let sz = half_points((self.opts.size - 3.0).max(9.0));
            rpr.push_str(&format!(r#"<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/>"#));
        }
        if run.u && !link {
            rpr.push_str(r#"<w:u w:val="single"/>"#);
        }
        if run.sup || run.sub {
            rpr.push_str(&format!(r#"<w:vertAlign w:val="{}"/>"#, if run.sup { "superscript" } else { "subscript" }));
        }
        if rtl_dir {
            rpr.push_str("<w:rtl/>");
        }
        let rpr = if rpr.is_empty() { String::new() } else { format!("<w:rPr>{rpr}</w:rPr>") };
        format!("<w:r>{rpr}{}</w:r>", Self::text_xml(text))
    }

    fn para(&mut self, p: &Para, in_table: bool, last_in_cell: bool) -> String {
        let mut ppr = String::new();
        if p.heading > 0 {
            ppr.push_str(&format!(r#"<w:pStyle w:val="Heading{}"/>"#, p.heading.min(4)));
        }
        if p.quote {
            ppr.push_str(r#"<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>"#);
        }
        if p.rtl {
            ppr.push_str("<w:bidi/>");
        }
        if in_table {
            ppr.push_str(&format!(r#"<w:spacing w:before="20" w:after="{}"/>"#, if last_in_cell { 20 } else { 60 }));
        } else if p.tight {
            ppr.push_str(r#"<w:spacing w:before="0" w:after="40"/>"#);
        }
        let level = p.level as u32 + p.quote as u32;
        if !p.marker.is_empty() {
            // `w:left` is the leading edge (the right side) in a right-to-left paragraph
            ppr.push_str(&format!(r#"<w:ind w:left="{}" w:hanging="360"/>"#, 360 * (level + 1)));
        } else if level > 0 {
            ppr.push_str(&format!(r#"<w:ind w:left="{}"/>"#, 360 * level));
        }
        if p.center {
            ppr.push_str(r#"<w:jc w:val="center"/>"#);
        } else if self.opts.justify && p.heading == 0 && !in_table {
            ppr.push_str(r#"<w:jc w:val="both"/>"#);
        }

        let mut xml = String::from("<w:p>");
        if !ppr.is_empty() {
            xml.push_str(&format!("<w:pPr>{ppr}</w:pPr>"));
        }
        if !p.marker.is_empty() {
            xml.push_str(&self.run_xml(&format!("{}\t", p.marker), &Run::default(), p.rtl, false));
        }
        let full: String = p.runs.iter().map(|r| r.text.as_str()).collect();
        let dirs = rtl::resolve_dirs(&full, p.rtl);
        let mut k = 0;
        for r in &p.runs {
            let chars: Vec<char> = r.text.chars().collect();
            let d = &dirs[k..k + chars.len()];
            k += chars.len();
            if chars.is_empty() {
                continue;
            }
            let href = r.href.trim();
            let link = href.starts_with("http://") || href.starts_with("https://") || href.starts_with("mailto:");
            if link {
                let id = self.link_id(href);
                xml.push_str(&format!(r#"<w:hyperlink r:id="{id}" w:history="1">"#));
            }
            let mut start = 0;
            for i in 1..=chars.len() {
                if i == chars.len() || d[i] != d[start] {
                    let seg: String = chars[start..i].iter().collect();
                    xml.push_str(&self.run_xml(&seg, r, d[start], link));
                    start = i;
                }
            }
            if link {
                xml.push_str("</w:hyperlink>");
            }
        }
        xml.push_str("</w:p>");
        xml
    }

    fn pre(&self, text: &str) -> String {
        let sz = half_points((self.opts.size - 4.0).max(9.0));
        format!(
            r#"<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="{MONO_FONT}" w:hAnsi="{MONO_FONT}" w:cs="{MONO_FONT}"/><w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/></w:rPr>{}</w:r></w:p>"#,
            Self::text_xml(text.trim_end_matches('\n'))
        )
    }

    fn table(&mut self, t: &Table) -> String {
        let ncols = t.rows.iter().map(Vec::len).max().unwrap_or(0);
        if ncols == 0 {
            return String::new();
        }
        let w = TEXT_WIDTH / ncols as u32;
        let mut xml = String::from(r#"<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/>"#);
        if t.rtl {
            xml.push_str("<w:bidiVisual/>");
        }
        xml.push_str(r#"<w:tblW w:w="5000" w:type="pct"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>"#);
        for _ in 0..ncols {
            xml.push_str(&format!(r#"<w:gridCol w:w="{w}"/>"#));
        }
        xml.push_str("</w:tblGrid>");
        for (ri, row) in t.rows.iter().enumerate() {
            let header = t.header && ri == 0;
            xml.push_str("<w:tr>");
            if header {
                xml.push_str("<w:trPr><w:tblHeader/></w:trPr>");
            }
            for ci in 0..ncols {
                xml.push_str(&format!(r#"<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>"#));
                if header {
                    xml.push_str(r#"<w:shd w:val="clear" w:color="auto" w:fill="E8EAF0"/>"#);
                }
                xml.push_str("</w:tcPr>");
                match row.get(ci) {
                    Some(paras) if !paras.is_empty() => {
                        for (pi, p) in paras.iter().enumerate() {
                            let x = self.para(p, true, pi + 1 == paras.len());
                            xml.push_str(&x);
                        }
                    }
                    _ => xml.push_str(if t.rtl { "<w:p><w:pPr><w:bidi/></w:pPr></w:p>" } else { "<w:p/>" }),
                }
                xml.push_str("</w:tc>");
            }
            xml.push_str("</w:tr>");
        }
        xml.push_str("</w:tbl>");
        // Word needs a paragraph between consecutive tables
        xml.push_str(if t.rtl { "<w:p><w:pPr><w:bidi/></w:pPr></w:p>" } else { "<w:p/>" });
        xml
    }

    fn block(&mut self, b: &Block) {
        let x = match b {
            Block::P(p) => self.para(p, false, false),
            Block::Pre(p) => self.pre(&p.text),
            Block::Hr => r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>"#.to_string(),
            Block::Table(t) => self.table(t),
        };
        self.body.push_str(&x);
    }
}

fn styles_xml(o: &DocxOptions) -> String {
    let font = esc(&o.font);
    let cs = half_points(o.size);
    let latin = half_points((o.size - 2.0).max(10.0));
    let mut headings = String::new();
    for (level, extra) in [(1u8, 6.0f32), (2, 4.0), (3, 2.0), (4, 1.0)] {
        headings.push_str(&format!(
            r#"<w:style w:type="paragraph" w:styleId="Heading{level}"><w:name w:val="heading {level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="{}" w:after="80"/><w:outlineLvl w:val="{}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="1F3A68"/><w:sz w:val="{}"/><w:szCs w:val="{}"/></w:rPr></w:style>"#,
            if level <= 2 { 240 } else { 160 },
            level - 1,
            half_points((o.size - 2.0).max(10.0) + extra),
            half_points(o.size + extra),
        ));
    }
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="{NS_W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="{LATIN_FONT}" w:hAnsi="{LATIN_FONT}" w:eastAsia="{LATIN_FONT}" w:cs="{font}"/><w:sz w:val="{latin}"/><w:szCs w:val="{cs}"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="fa-IR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>{headings}<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="1F5BB8"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:left w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:right w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders></w:tblPr></w:style></w:styles>"#
    )
}

/// Build the .docx file in memory.
pub fn build_docx(blocks: &[Block], opts: &DocxOptions) -> std::io::Result<Vec<u8>> {
    let mut w = Writer { body: String::new(), links: Vec::new(), opts };
    for b in blocks {
        w.block(b);
    }
    let rtl_paras = blocks.iter().filter(|b| matches!(b, Block::P(p) if p.rtl)).count();
    let ltr_paras = blocks.iter().filter(|b| matches!(b, Block::P(p) if !p.rtl)).count();
    let sect_bidi = if rtl_paras >= ltr_paras { "<w:bidi/>" } else { "" };
    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="{NS_W}" xmlns:r="{NS_R}"><w:body>{}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1417" w:bottom="1134" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>{sect_bidi}</w:sectPr></w:body></w:document>"#,
        w.body
    );
    let mut rels = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>"#,
    );
    for (i, url) in w.links.iter().enumerate() {
        rels.push_str(&format!(
            r#"<Relationship Id="rIdL{}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="{}" TargetMode="External"/>"#,
            i + 1,
            esc(url)
        ));
    }
    rels.push_str("</Relationships>");

    let files: Vec<(&str, String)> = vec![
        ("[Content_Types].xml", r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>"#.to_string()),
        ("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>"#.to_string()),
        ("docProps/core.xml", format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>{}</dc:title><dc:creator>Paik</dc:creator></cp:coreProperties>"#, esc(&opts.title))),
        ("docProps/app.xml", r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Paik</Application></Properties>"#.to_string()),
        ("word/_rels/document.xml.rels", rels),
        ("word/document.xml", document),
        ("word/styles.xml", styles_xml(opts)),
        ("word/settings.xml", format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="{NS_W}"><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>"#)),
    ];

    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, content) in files {
        zip.start_file(name, options).map_err(std::io::Error::other)?;
        zip.write_all(content.as_bytes())?;
    }
    Ok(zip.finish().map_err(std::io::Error::other)?.into_inner())
}

pub fn write_docx(blocks: &[Block], opts: &DocxOptions, path: &Path) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let bytes = build_docx(blocks, opts)?;
    std::fs::write(path, bytes)
}

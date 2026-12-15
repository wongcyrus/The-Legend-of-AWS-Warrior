"""Minimal stdlib-only OOXML (.xlsx) workbook generator for Teacher Admin exports.

Generates standards-compliant ECMA-376 Excel workbooks with frozen headers,
auto-filters, column widths, numeric cell typing, and spreadsheet formula
injection neutralization — without third-party dependencies.
"""
from __future__ import annotations

import io
import math
import re
from typing import Any, List, Sequence, Tuple
import zipfile
from xml.sax.saxutils import escape

XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

_XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_SHEET_INVALID_RE = re.compile(r"[:\\/?*\[\]]")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_spreadsheet_text(value: Any) -> str:
    """Strip invalid XML 1.0 chars and neutralize Excel formula injection."""
    text = "" if value is None else str(value)
    text = _XML_ILLEGAL_RE.sub("", text)
    if text and text[0] in _FORMULA_PREFIXES:
        text = "'" + text
    return text


def sanitize_sheet_name(name: str, fallback: str = "Sheet") -> str:
    """Return a valid Excel worksheet name (<= 31 chars, no forbidden punctuation)."""
    cleaned = _SHEET_INVALID_RE.sub("_", str(name or "").strip())
    cleaned = cleaned.strip("'")[:31].strip()
    return cleaned or fallback[:31]


def col_index_to_letter(idx_1based: int) -> str:
    """Convert a 1-based column index into an Excel column reference (A, B, ..., AA)."""
    if idx_1based < 1:
        raise ValueError(f"Column index must be >= 1, got {idx_1based}")
    letters: List[str] = []
    n = idx_1based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))


def _is_numeric_cell(value: Any) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    if isinstance(value, float):
        return math.isfinite(value)
    return False


def _cell_display_len(value: Any) -> int:
    if value is None:
        return 0
    if isinstance(value, float) and math.isfinite(value):
        return len(f"{value:.1f}")
    return len(str(value))


def _render_sheet_xml(
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    *,
    tab_selected: bool,
) -> str:
    col_count = max(1, len(headers))
    total_rows = max(1, 1 + len(rows))
    last_col = col_index_to_letter(col_count)
    dimension_ref = f"A1:{last_col}{total_rows}"

    # Auto-size columns within sane bounds using header + sampled cell widths.
    widths = [max(10, len(str(h)) + 3) for h in headers] or [12]
    for row in rows[:500]:
        for idx, val in enumerate(row):
            if idx < len(widths):
                widths[idx] = max(widths[idx], _cell_display_len(val) + 2)
    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{min(48, max(8, w))}" customWidth="1"/>'
        for i, w in enumerate(widths)
    )

    row_xml_parts: List[str] = []

    # Row 1: frozen bold navy header
    hdr_cells: List[str] = []
    for c_idx, hdr in enumerate(headers, start=1):
        ref = f"{col_index_to_letter(c_idx)}1"
        safe_hdr = escape(sanitize_spreadsheet_text(hdr))
        hdr_cells.append(f'<c r="{ref}" t="inlineStr" s="1"><is><t xml:space="preserve">{safe_hdr}</t></is></c>')
    row_xml_parts.append(f'<row r="1" ht="22" customHeight="1">{"".join(hdr_cells)}</row>')

    # Data rows
    for r_idx, row in enumerate(rows, start=2):
        cells: List[str] = []
        for c_idx in range(1, col_count + 1):
            val = row[c_idx - 1] if (c_idx - 1) < len(row) else None
            if val is None or val == "":
                continue
            ref = f"{col_index_to_letter(c_idx)}{r_idx}"
            if _is_numeric_cell(val):
                style_attr = ' s="2"' if isinstance(val, float) else ""
                cells.append(f'<c r="{ref}" t="n"{style_attr}><v>{val}</v></c>')
            else:
                safe_text = escape(sanitize_spreadsheet_text(val))
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{safe_text}</t></is></c>')
        row_xml_parts.append(f'<row r="{r_idx}">{"".join(cells)}</row>')

    sel_attr = ' tabSelected="1"' if tab_selected else ""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<dimension ref="{dimension_ref}"/>'
        "<sheetViews>"
        f'<sheetView{sel_attr} workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        "</sheetView>"
        "</sheetViews>"
        '<sheetFormatPr defaultRowHeight="18"/>'
        f"<cols>{cols_xml}</cols>"
        f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
        f'<autoFilter ref="{dimension_ref}"/>'
        "</worksheet>"
    )


def _styles_xml() -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>'
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
        "</fonts>"
        '<fills count="3">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill>'
        "</fills>"
        '<borders count="1">'
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        "</borders>"
        '<cellStyleXfs count="1">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'
        "</cellStyleXfs>"
        '<cellXfs count="3">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
        '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        "</cellXfs>"
        '<cellStyles count="1">'
        '<cellStyle name="Normal" xfId="0" builtinId="0"/>'
        "</cellStyles>"
        "</styleSheet>"
    )


def build_xlsx_workbook(
    sheets: Sequence[Tuple[str, Sequence[str], Sequence[Sequence[Any]]]],
) -> bytes:
    """Build a multi-sheet .xlsx workbook in memory and return its ZIP bytes."""
    if not sheets:
        raise ValueError("Workbook must contain at least one worksheet")

    used_names: set[str] = set()
    normalized_sheets: List[Tuple[str, Sequence[str], Sequence[Sequence[Any]]]] = []
    for idx, (raw_name, headers, rows) in enumerate(sheets, start=1):
        base = sanitize_sheet_name(raw_name, fallback=f"Sheet{idx}")
        candidate = base
        suffix_num = 2
        while candidate.lower() in used_names:
            suffix = f"_{suffix_num}"
            candidate = f"{base[: 31 - len(suffix)]}{suffix}"
            suffix_num += 1
        used_names.add(candidate.lower())
        normalized_sheets.append((candidate, headers, rows))

    n_sheets = len(normalized_sheets)
    ct_overrides = [
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.styles+xml"/>',
    ]
    sheet_entries: List[str] = []
    wb_rels: List[str] = []

    for idx, (sheet_name, _, _) in enumerate(normalized_sheets, start=1):
        ct_overrides.append(
            f'<Override PartName="/xl/worksheets/sheet{idx}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        )
        sheet_entries.append(f'<sheet name="{escape(sheet_name)}" sheetId="{idx}" r:id="rId{idx}"/>')
        wb_rels.append(
            f'<Relationship Id="rId{idx}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{idx}.xml"/>'
        )

    wb_rels.append(
        f'<Relationship Id="rId{n_sheets + 1}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
    )

    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'{"".join(ct_overrides)}'
        "</Types>"
    )
    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets>{"".join(sheet_entries)}</sheets>'
        "</workbook>"
    )
    workbook_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'{"".join(wb_rels)}'
        "</Relationships>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml.encode("utf-8"))
        zf.writestr("_rels/.rels", root_rels_xml.encode("utf-8"))
        zf.writestr("xl/workbook.xml", workbook_xml.encode("utf-8"))
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels_xml.encode("utf-8"))
        zf.writestr("xl/styles.xml", _styles_xml().encode("utf-8"))
        for idx, (_, headers, rows) in enumerate(normalized_sheets, start=1):
            sheet_xml = _render_sheet_xml(headers, rows, tab_selected=(idx == 1))
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", sheet_xml.encode("utf-8"))
    return buf.getvalue()

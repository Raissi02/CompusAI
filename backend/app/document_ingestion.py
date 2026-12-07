from __future__ import annotations

from io import BytesIO
from pathlib import PurePath
from zipfile import BadZipFile, ZipFile

from docx import Document as WordDocument
from docx.opc.exceptions import PackageNotFoundError
from pypdf import PdfReader
from pypdf.errors import PdfReadError


MAX_DOCUMENT_FILE_BYTES = 10 * 1024 * 1024
MAX_DOCUMENT_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
MAX_DOCUMENT_PDF_PAGES = 500
MIN_EXTRACTED_TEXT_LENGTH = 40


class DocumentExtractionError(ValueError):
    pass


def extract_document_text(filename: str, content: bytes) -> tuple[str, str]:
    extension = PurePath(filename).suffix.casefold()
    if extension == ".pdf":
        return _extract_pdf_text(content), "application/pdf"
    if extension == ".docx":
        return _extract_docx_text(content), (
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        )
    raise DocumentExtractionError("Only PDF and DOCX documents are supported.")


def _extract_pdf_text(content: bytes) -> str:
    if not content.startswith(b"%PDF-"):
        raise DocumentExtractionError("The uploaded file is not a valid PDF.")
    try:
        reader = PdfReader(BytesIO(content), strict=True)
        if reader.is_encrypted:
            raise DocumentExtractionError("Password-protected PDFs cannot be indexed.")
        if len(reader.pages) > MAX_DOCUMENT_PDF_PAGES:
            raise DocumentExtractionError(
                f"PDFs may contain at most {MAX_DOCUMENT_PDF_PAGES} pages."
            )
        text = "\n\n".join(page.extract_text() or "" for page in reader.pages)
    except (PdfReadError, OSError, ValueError) as error:
        if isinstance(error, DocumentExtractionError):
            raise
        raise DocumentExtractionError("The PDF could not be read.") from error
    return _require_extractable_text(text)


def _extract_docx_text(content: bytes) -> str:
    try:
        with ZipFile(BytesIO(content)) as archive:
            if "[Content_Types].xml" not in archive.namelist():
                raise DocumentExtractionError("The uploaded file is not a valid DOCX document.")
            if sum(item.file_size for item in archive.infolist()) > MAX_DOCUMENT_UNCOMPRESSED_BYTES:
                raise DocumentExtractionError("The DOCX expands beyond the supported size limit.")
        document = WordDocument(BytesIO(content))
    except (BadZipFile, PackageNotFoundError, KeyError, OSError, ValueError) as error:
        if isinstance(error, DocumentExtractionError):
            raise
        raise DocumentExtractionError("The DOCX document could not be read.") from error
    paragraphs = [paragraph.text.strip() for paragraph in document.paragraphs if paragraph.text.strip()]
    tables = [
        " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
        for table in document.tables
        for row in table.rows
    ]
    return _require_extractable_text("\n".join(paragraphs + [row for row in tables if row]))


def _require_extractable_text(text: str) -> str:
    normalized = "\n".join(line.strip() for line in text.splitlines() if line.strip())
    if len(normalized) < MIN_EXTRACTED_TEXT_LENGTH:
        raise DocumentExtractionError(
            "No readable text was extracted. Scanned documents require OCR before indexing."
        )
    return normalized

import sys
from pathlib import Path
sys.path.insert(0, "C:/HSE/outputs/pdf-tools")
import pymupdf

folder = Path("C:/HSE/outputs/sewo-pdf-qa")
for name in ["three-photos", "seven-photos"]:
    doc = pymupdf.open(folder / f"{name}.pdf")
    texts = []
    image_count = 0
    print(name, "pages:", len(doc))
    for index, page in enumerate(doc):
        text = page.get_text()
        texts.append(text)
        page.get_pixmap(matrix=pymupdf.Matrix(1.4, 1.4)).save(folder / f"{name}-{index+1}.png")
        titles = [title for title in ["Occurrence description", "Immediate action and classification", "Root cause analysis", "Correction plan"] if title in text]
        if "Photo evidence" in text:
            titles.append("Photo evidence")
        for info in page.get_image_info():
            image_count += 1
            bbox = pymupdf.Rect(info["bbox"])
            panels = [drawing["rect"] for drawing in page.get_drawings() if abs(drawing["rect"].x0 - 46) < 0.2 and abs(drawing["rect"].x1 - 549) < 0.2]
            assert any(panel.contains(bbox) for panel in panels), bbox
            assert bbox.height > 200 or bbox.width > 400, bbox
        print("page", index + 1, titles)
        overflow = [(block[0:4], block[4][:70]) for block in page.get_text("blocks") if block[0] < 0 or block[1] < 0 or block[2] > page.rect.width or block[3] > page.rect.height]
        assert not overflow, overflow
    full = "\n".join(texts)
    (folder / f"{name}.txt").write_text(full, encoding="utf-8")
    assert full.count("Sensibilização") == 1
    assert full.count("Inspeção de Paredes Stralis") == 1
    assert "Descrição repetida" not in full
    assert "CHECK POSSIBLE CAUSES" not in full
    if name == "seven-photos":
        assert full.count("Ação complementar") == 18
    assert image_count == (7 if name == "seven-photos" else 3), image_count
    assert "Image unavailable" not in full
    print("Embedded images:", image_count)
    print("Content and page bounds verified.")

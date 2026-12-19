import io
import json
import posixpath
import sys
import xml.etree.ElementTree as ET
import zipfile


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def extract(workbook, recipe):
    with zipfile.ZipFile(io.BytesIO(workbook)) as archive:
        def read(path):
            require(archive.namelist().count(path) == 1, "Missing or ambiguous spreadsheet part")
            with archive.open(path) as stream:
                data = stream.read(67108865)
            require(len(data) <= 67108864 and b"<!DOCTYPE" not in data and b"\0" not in data, "Unsupported XML")
            return data

        def unique(items):
            values = list(items)
            require(len(values) == 1, "Ambiguous or missing sheet")
            return values[0]

        book = ET.fromstring(read("xl/workbook.xml"))
        rels = ET.fromstring(read("xl/_rels/workbook.xml.rels"))
        sheet = unique(e for e in book.findall(".//{*}sheet") if e.get("name") == recipe["sheet"])
        rid = unique(v for k, v in sheet.attrib.items() if k.endswith("}id"))
        rel = unique(e for e in rels if e.get("Id") == rid)
        require(rel.get("TargetMode", "Internal") == "Internal" and rel.get("Type", "").endswith("/worksheet"), "Expected a local worksheet")
        path = posixpath.normpath(posixpath.join("/xl", rel.attrib["Target"])).lstrip("/")
        columns = {col for pair in recipe["pairs"] for col in pair.split("/")}
        wanted = {col + str(i) for col in columns for i in range(recipe["start"], recipe["end"] + 1)}
        cells = {}
        for _, element in ET.iterparse(io.BytesIO(read(path))):
            if element.tag.endswith("}c") and element.get("r") in wanted:
                address = element.get("r")
                require(address not in cells and element.get("t", "n") == "n" and element.find("{*}f") is None, "Ambiguous, formula or nonnumeric cell " + address)
                cells[address] = unique(element.findall("{*}v")).text
            if element.tag.endswith("}row"):
                element.clear()
        require(len(cells) == len(wanted), "Incomplete range")
        return cells


if __name__ == "__main__":
    try:
        recipe = json.loads(sys.argv[1])
        if recipe["operation"] == "drawing":
            from pathlib import Path
            sys.path.append(str(Path(__file__).resolve().parent))
            from paths import drawing
            extract = drawing
        print(json.dumps(extract(sys.stdin.buffer.read(), recipe)))
    except Exception as error:
        sys.exit(str(error))

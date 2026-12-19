import io
from decimal import Decimal
from pypdf import PdfReader


def drawing(data, recipe):
    page = PdfReader(io.BytesIO(data), strict=True).pages[recipe["page"] - 1]
    if page.rotation:
        raise ValueError("Rotated pages are unsupported")
    top = Decimal(str(page.mediabox.top))
    wanted = {start for key in ("left", "right") for start in recipe[key]}
    paths = {}
    stack = []
    x = y = Decimal(0)
    translated = True
    pending = None
    for i, (args, op) in enumerate(page.get_contents().operations):
        if pending is not None and op != b"l":
            if op != b"S":
                raise ValueError("Expected a complete stroked polyline")
            pending = None
        if op == b"q":
            stack.append((x, y, translated))
        elif op == b"Q":
            x, y, translated = stack.pop()
        elif op == b"cm":
            translated = translated and list(args[:4]) == [1, 0, 0, 1]
            x += Decimal(str(args[4]))
            y += Decimal(str(args[5]))
        if i in wanted:
            if op != b"m" or not translated:
                raise ValueError("Expected a translated line at the selected operation")
            paths[i] = pending = []
        if pending is not None:
            pending.append((x + Decimal(str(args[0])), top - y - Decimal(str(args[1]))))
    if pending is not None or set(paths) != wanted:
        raise ValueError("Incomplete drawing")
    left, right = ([point for start in recipe[k] for point in paths[start]] for k in ("left", "right"))
    if len(left) != recipe["points"] or len(left) != len(right):
        raise ValueError("Unexpected point count")
    result = {}
    for i, ((ax, ay), (bx, by)) in enumerate(zip(left, right), 1):
        if ax != bx:
            raise ValueError("Horizontal positions differ at point " + str(i))
        result["A" + str(i)] = str(ay)
        result["B" + str(i)] = str(by)
    return result

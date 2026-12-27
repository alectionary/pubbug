import io
import unittest
from zipfile import ZipFile
import numpy as np
from screen import bank, workbook


def fixture(values):
    out = io.BytesIO()
    cells = "".join(
        f'<c r="A{i}"><v>{v}</v></c>' for i, v in enumerate(values, 1) if v is not None
    )
    with ZipFile(out, "w") as archive:
        archive.writestr(
            "xl/worksheets/sheet1.xml",
            f'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">{cells}</worksheet>',
        )
    return out.getvalue()


class Screening(unittest.TestCase):
    def test_numeric_run(self):
        index = bank()
        values = list(7 + 3 * np.random.RandomState(42).normal(size=12))
        count, found = workbook(fixture(values), index)
        self.assertEqual(count, 1)
        self.assertEqual(found[1:7], ["A", 1, "RandomState", 42, "normal", 0])
        for series in (
            values[::-1],
            values[:6] + [None] + values[6:],
            [1] * 12,
            values[:11] + [5],
        ):
            self.assertIsNone(workbook(fixture(series), index)[1])


if __name__ == "__main__":
    unittest.main()

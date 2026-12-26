import ast
import unittest
from pathlib import Path


class Pipeline(unittest.TestCase):
    def test_syntax(self):
        for file in Path(__file__).parent.glob("*.py"):
            ast.parse(file.read_text())

    def test_no_outcome_features(self):
        source = (Path(__file__).parent / "context.py").read_text()
        function = source.split("def context(root):")[1].split("def digest(")[0]
        self.assertNotIn("retract", function)
        self.assertNotIn("erratum", function)
        features = function.split("features = [")[1].split("rows.append")[0]
        for field in ("hits", "matches", "reported", "decimals", "notice", "journal"):
            self.assertNotIn(field, features)

    def test_fold_groups(self):
        from train_split import fold
        self.assertEqual(fold("journal"), fold("journal"))
        self.assertEqual(set(map(fold, range(100))), set(range(5)))


if __name__ == "__main__":
    unittest.main()

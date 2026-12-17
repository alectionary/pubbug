import ts from "typescript";
import { readFileSync } from "node:fs";

const CARD_PATHS = [
  "src/app/api/og/[id]/route.tsx",
  "src/app/api/og/paper/route.tsx",
];

export function checkLayout(text, label = CARD_PATHS[0]) {
  const file = ts.createSourceFile(
    label,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  function walk(node) {
    if (
      ts.isJsxElement(node) &&
      node.children.filter((c) => c.getText(file).trim()).length > 1
    ) {
      const style = node.openingElement.attributes.properties.find(
        (x) => x.name?.getText(file) === "style",
      )?.initializer?.expression;
      if (
        !style?.properties?.some(
          (x) =>
            x.name?.getText(file) === "display" &&
            x.initializer?.text === "flex",
        )
      ) {
        throw Error(
          label +
            ":" +
            (file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1) +
            " Multiple card children need display flex",
        );
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(file);
}

for (const cardPath of CARD_PATHS) {
  checkLayout(readFileSync(cardPath, "utf8"), cardPath);
}

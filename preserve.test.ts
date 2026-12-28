import { expect, it } from "vitest";
import { preserve } from "./preserve.ts";

const pose = {
  angles: { head: 1, arm: 0.001 },
  items: [],
  side: "left",
  note: '猫 "}" \\',
};
const design = { elsewhere: { wave: pose }, poses: { wave: pose } };
function check(source: string, next: unknown, expected: string) {
  const actual = preserve(source, next);
  expect(JSON.parse(actual)).toEqual(next);
  expect(actual).toBe(expected);
}
for (const indent of ["", "  ", "    ", "\t"]) {
  for (const end of ["", "\r\n"]) {
    const layout = (value: unknown) =>
      JSON.stringify(value, null, indent).replaceAll("\n", end || "\n") + end;
    it(
      "preserves literals and whitespace " + JSON.stringify({ indent, end }),
      () => {
        const source = layout(design)
          .replaceAll("0.001", "1e-3")
          .replaceAll(/1(?=,)/g, "1.0");
        check(source, design, source);
        const next = JSON.parse(source);
        next.poses.wave.side = "right";
        const i = source.lastIndexOf('"left"');
        check(
          source,
          next,
          source.slice(0, i) + '"right"' + source.slice(i + 6),
        );
        const added = { ...design, poses: { wave: pose, bow: pose } };
        check(
          source,
          added,
          layout(added)
            .replaceAll("0.001", "1e-3")
            .replaceAll(/1(?=,)/g, "1.0"),
        );
      },
    );
    it("fills empty poses " + JSON.stringify({ indent, end }), () => {
      check(
        layout({ poses: {} }),
        { poses: { wave: pose } },
        layout({ poses: { wave: pose } }),
      );
    });
  }
}
it("keeps one entry per line, escaped keys and nested edits", () => {
  const row = String.raw`{"side":"left", "angles":{"arm":1.0}, "items":[], "expression":{"eyes":{"a":1}, "mouth":{"b":1}}}`;
  const source = '{\n  "poses": {\n    "w\\u0061ve": ' + row + "\n  }\n}\n";
  const next = JSON.parse(source);
  next.poses.bow = structuredClone(next.poses.wave);
  next.poses.wave.expression.mouth = { c: 1 };
  check(
    source,
    next,
    source.replace(row, row.replace('"b"', '"c"') + ',\n    "bow": ' + row),
  );
});
it("keeps shadowed keys when changing the effective value", () => {
  const source = '{"name":"early","name":"late"}';
  check(source, JSON.parse(source), source);
  check(source, { name: "last" }, source.replace("late", "last"));
});
it("removes a face override and extends shape arrays", () => {
  const source =
    '{"shape":[1.0,2],"pose":{"expression":{},"face":"one","hidden":[]}}';
  const expected =
    '{"shape":[1.0,2,{"view":[1,2]}],"pose":{"face":"two","hidden":[]}}';
  check(source, JSON.parse(expected), expected);
});

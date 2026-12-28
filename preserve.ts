type Entry = { key: string; start: number; colon: string; node: Span };
type Span = { start: number; end: number; entries?: Entry[] };

export function preserve(source: string, design: unknown) {
  const tokens = source.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g);
  const take = () => tokens.next().value!;
  let token = take();
  function scan(): Span {
    const start = token.index;
    const object = token[0] === "{";
    if (!object && token[0] !== "[")
      return { start, end: start + token[0].length };
    const entries: Entry[] = [];
    token = take();
    while (token[0] !== "}" && token[0] !== "]") {
      const first = token;
      let key = String(entries.length),
        colon = "";
      if (object) {
        key = JSON.parse(first[0]);
        take();
        token = take();
        colon = source.slice(first.index + first[0].length, token.index);
      }
      entries.push({ key, start: first.index, colon, node: scan() });
      token = take();
      if (token[0] === ",") token = take();
    }
    return { start, end: token.index + 1, entries };
  }
  const root = scan();
  const newline = source.match(/\r\n?|\n/)?.[0] ?? "\n";
  const unit = source.match(/[\n\r]([ \t]+)"/)?.[1] ?? "";
  function render(
    span: Span,
    value: unknown,
    indent: string,
    step: string,
    poses = false,
  ): string {
    const { start, end, entries } = span;
    const raw = source.slice(start, end);
    if (
      !entries ||
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) !== (raw[0] === "[")
    ) {
      return !entries && JSON.parse(raw) === value
        ? raw
        : JSON.stringify(value);
    }
    const array = Array.isArray(value);
    const pending = new Map(
      Object.entries(value).filter(([, v]) => v !== undefined),
    );
    const last = entries.at(-1);
    const before = last
      ? source.slice(start + 1, entries[0].start)
      : step
        ? newline + indent + step
        : "";
    const after = last
      ? source.slice(last.node.end, end - 1)
      : step
        ? newline + indent
        : "";
    const multiline = /[\r\n]/.test(before);
    const childIndent = multiline ? before.split(/[\n\r]/).at(-1)! : indent;
    const childStep = multiline ? childIndent.slice(indent.length) : "";
    const colon = last?.colon || (step ? ": " : ":");
    const separator = (i: number) =>
      source.slice(entries[i - 1].node.end, entries[i].start);
    const comma =
      entries.length > 1
        ? separator(entries.length - 1)
        : "," + (multiline ? before : colon.endsWith(" ") ? " " : "");
    const chunks: string[] = [];
    const effective = new Map(entries.map(({ key, node }) => [key, node]));
    entries.forEach(({ key, start: from, node }, i) => {
      if (!pending.has(key)) return;
      if (chunks.length) chunks.push(separator(i));
      if (effective.get(key) !== node) {
        chunks.push(source.slice(from, node.end));
        return;
      }
      chunks.push(
        source.slice(from, node.start),
        render(
          node,
          pending.get(key),
          childIndent,
          childStep,
          span === root && key === "poses",
        ),
      );
      pending.delete(key);
    });
    for (const [key, item] of pending) {
      if (chunks.length) chunks.push(comma);
      if (!array) chunks.push(JSON.stringify(key), colon);
      chunks.push(
        poses && last
          ? render(last.node, item, childIndent, childStep)
          : JSON.stringify(item, null, childStep).replaceAll(
              "\n",
              newline + childIndent,
            ),
      );
    }
    if (!chunks.length) return last ? raw[0] + raw.at(-1) : raw;
    return raw[0] + before + chunks.join("") + after + raw.at(-1);
  }
  return (
    source.slice(0, root.start) +
    render(root, design, "", unit) +
    source.slice(root.end)
  );
}

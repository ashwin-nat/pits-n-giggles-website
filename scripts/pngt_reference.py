"""Writes the pngt Python reference pages (MDX bodies) from the installed `pngt` package, as JSON.

Run by scripts/pngt-docs-sync.mjs, inside a venv holding `pngt` and `griffe`:

    python -I pngt_reference.py <out.json> <base route>

One page per name in `pngt.__all__`, under functions/, classes/, constants/ or exceptions/, with its
signature and docstring as written; and an overview listing them. Classes list their public fields,
properties and methods, inherited ones included (`Lap` from the unexported `LapMetadata`). Exported
names in type cells link to their pages, under <base route>. The sync script adds the frontmatter.

Output: {"overview": body, "pages": [{"path", "title", "description", "body"}]}, `path` relative to the
base, e.g. "classes/pngtfile".
"""

import ast
import json
import re
import sys
from dataclasses import dataclass, field

import griffe

PACKAGE = "pngt"

SECTION_TITLES = {
    "parameters": "Parameters",
    "other parameters": "Other parameters",
    "raises": "Raises",
    "returns": "Returns",
    "yields": "Yields",
}


def mdx_text(text: str, links=None) -> str:
    """Escapes what MDX would read as JSX or expressions, outside `code` spans. With `links`, a code
    span naming a public name (`Lap`, `PngtFile.lap()`) becomes a link to it."""
    parts = re.split(r"(`[^`]*`)", text)
    for i in range(len(parts)):
        if i % 2 == 0:
            parts[i] = (parts[i].replace("{", "\\{").replace("}", "\\}")
                        .replace("<", "&lt;").replace(">", "&gt;"))
        elif links:
            parts[i] = links.code_md(parts[i][1:-1])
    return "".join(parts)


def table_cell(text: str) -> str:
    return text.replace("|", "\\|")


def is_code(paragraph: str) -> bool:
    """A docstring paragraph is an example if it parses as Python and is more than a bare word."""
    try:
        tree = ast.parse(paragraph)
    except SyntaxError:
        return False
    return not (len(tree.body) == 1 and isinstance(tree.body[0], ast.Expr)
                and isinstance(tree.body[0].value, ast.Name))


def prose(text: str, links) -> str:
    """Text as written: its paragraphs, with each run of example paragraphs as one Python code block."""
    out, code = [], []

    def flush_code() -> None:
        if code:
            out.append("```python\n" + "\n\n".join(code) + "\n```")
            code.clear()

    for paragraph in re.split(r"\n\s*\n", text.strip()):
        if is_code(paragraph):
            code.append(paragraph)
        else:
            flush_code()
            out.append(mdx_text(paragraph, links))
    flush_code()
    return "\n\n".join(out)


@dataclass
class Doc:
    """A docstring as Markdown, less the sections that go in their own places: `Attributes:` in the
    fields table, and for a function, `Args:` in its parameters table, `Returns:` under its return type
    and `Raises:` in its Raises section. Descriptions are Markdown already, links included."""
    text: str = ""
    attributes: dict = field(default_factory=dict)
    parameters: dict = field(default_factory=dict)
    returns: str = ""
    raises: list = field(default_factory=list)


def docstring(obj, links) -> Doc:
    """Parsed as Google style, which is how the package writes them."""
    doc = Doc()
    if not obj.docstring:
        return doc

    def md(text: str) -> str:
        return mdx_text(text.replace("\n", " "), links)

    out = []
    for section in obj.docstring.parse("google", warnings=False):
        kind = section.kind.value
        if kind == "text":
            out.append(prose(section.value, links))
        elif kind == "attributes":
            doc.attributes.update({a.name: md(a.description) for a in section.value})
        elif kind == "parameters" and obj.is_function:
            doc.parameters.update({p.name: md(p.description) for p in section.value})
        elif kind == "returns" and obj.is_function:
            doc.returns = " ".join(md(r.description) for r in section.value)
        elif kind == "raises" and obj.is_function:
            doc.raises += [(str(r.annotation), md(r.description)) for r in section.value]
        elif kind in SECTION_TITLES:
            items = []
            for item in section.value:
                label = str(item.annotation) if kind == "raises" else getattr(item, "name", "")
                label = links.type_md(label, in_table=False) if label else ""
                items.append(f"- {label}: {md(item.description)}" if label else f"- {md(item.description)}")
            out.append(f"**{SECTION_TITLES[kind]}**\n\n" + "\n".join(items))
        else:
            raise SystemExit(f"{obj.path}: no rendering for a docstring {kind!r} section")
    doc.text = "\n\n".join(out)
    return doc


def target(obj):
    return obj.final_target if obj.is_alias else obj


def signature(func, name: str) -> str:
    params, kw_only_marked, after_pos_only = [], False, False
    for p in func.parameters:
        if p.name in ("self", "cls"):
            continue
        kind = p.kind.value
        if after_pos_only and kind != "positional-only":
            params.append("/")
            after_pos_only = False
        if kind == "positional-only":
            after_pos_only = True
        if kind == "keyword-only" and not kw_only_marked:
            params.append("*")
            kw_only_marked = True
        if kind == "variadic positional":
            kw_only_marked = True
        text = {"variadic positional": "*", "variadic keyword": "**"}.get(kind, "") + p.name
        if p.annotation is not None:
            text += f": {p.annotation}"
        if p.default is not None:
            text += f" = {p.default}" if p.annotation is not None else f"={p.default}"
        params.append(text)
    if after_pos_only:
        params.append("/")
    returns = f" -> {func.returns}" if func.returns is not None else ""
    one_line = f"def {name}({', '.join(params)}){returns}"
    if len(one_line) <= 100:
        return one_line
    return f"def {name}(\n" + "".join(f"    {p},\n" for p in params) + f"){returns}"


def default_of(attr) -> str:
    """A dataclass field's default: `x = 1` and `x = field(default=1, ...)` both give 1."""
    if attr.value is None:
        return ""
    value = str(attr.value)
    match = re.match(r"field\((?:.*,\s*)?default=([^,()]+)", value)
    return match.group(1).strip() if match else value


def is_exception(cls, pkg) -> bool:
    stack, seen = [cls], set()
    while stack:
        c = stack.pop()
        if c.path in seen:
            continue
        seen.add(c.path)
        for base in c.bases:
            name = str(base)
            if name in ("Exception", "BaseException"):
                return True
            if name in pkg.members:
                stack.append(target(pkg[name]))
    return False


def shown_bases(cls, exported: set) -> list:
    """The base classes a reader can see: all but the package's unexported ones (`Lap` is a
    `LapMetadata`, which isn't public). Builtins, like `ValueError`, stay."""
    def internal(base) -> bool:
        path = getattr(base, "canonical_path", "") or ""
        return path.startswith(f"{PACKAGE}.") and str(base) not in exported
    return [str(b) for b in cls.bases if not internal(b)]


def class_line(cls, exported: set) -> str:
    bases = shown_bases(cls, exported)
    return f"class {cls.name}({', '.join(bases)})" if bases else f"class {cls.name}"


GROUPS = {"functions": "Functions", "classes": "Classes", "constants": "Constants",
          "exceptions": "Exceptions"}


def public_members(cls) -> tuple:
    """A class's public fields, properties and methods, inherited ones included."""
    members = [target(m) for name, m in cls.all_members.items() if not name.startswith("_")]
    fields = [m for m in members if m.is_attribute and "property" not in m.labels]
    properties = [m for m in members if m.is_attribute and "property" in m.labels]
    methods = [m for m in members if m.is_function]
    return fields, properties, methods


# A reference in a docstring's code span: `Lap`, `open()`, `PngtFile.sensors`, `PngtFile.lap()`.
REFERENCE = re.compile(r"([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?(?:\(\))?")


class Links:
    """Where each exported name's page is, for linking names in type cells and docstrings.
    `members` is each class's public members, True for those with a heading of their own
    (properties and methods) and False for those in its fields table."""

    def __init__(self, base: str, group_of: dict, members: dict) -> None:
        self.base = base
        self.group_of = group_of
        self.members = members

    def url(self, name: str) -> str:
        return f"{self.base}/{self.group_of[name]}/{name.lower()}/"

    def code_md(self, text: str) -> str:
        """A docstring's code span: a link if it names a public name or a member of one, else as
        written. A member the class doesn't have fails the sync: it's a typo, or a name since removed."""
        match = REFERENCE.fullmatch(text)
        if not match or match.group(1) not in self.group_of:
            return f"`{text}`"
        name, member = match.group(1), match.group(2)
        url = self.url(name)
        if member:
            if member not in self.members.get(name, {}):
                raise SystemExit(f"a docstring names `{text}`, but {name} has no public member {member}")
            if self.members[name][member]:
                url += f"#{member.lower()}"
        return f"[`{text}`]({url})"

    def type_md(self, annotation: str, in_table: bool = True) -> str:
        """An annotation as inline code, with each exported name in it a link to its page:
        `Optional[SessionBest]` becomes `Optional[`, a linked `SessionBest`, and `]`. In a table, `|`
        is escaped; outside one, the escape would show."""
        code = (lambda text: f"`{table_cell(text)}`") if in_table else (lambda text: f"`{text}`")
        out, plain = [], ""
        for part in re.split(r"([A-Za-z_][A-Za-z0-9_]*)", annotation):
            if part in self.group_of:
                if plain:
                    out.append(code(plain))
                    plain = ""
                out.append(f"[`{part}`]({self.url(part)})")
            else:
                plain += part
        if plain:
            out.append(code(plain))
        return "".join(out)


def block(heading: str, code: str, doc: str) -> list:
    out = ([heading, ""] if heading else []) + [f"```python\n{code}\n```", ""]
    return out + [doc, ""] if doc else out


def table(header: list, rows: list) -> list:
    return (["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
            + ["| " + " | ".join(row) + " |" for row in rows] + [""])


def callable_body(func, name: str, level: int, links: Links) -> list:
    """A function's or method's signature and docstring, then, as TypeDoc's pages have them, its
    parameters, return type and the errors it raises, with the package's types linked. `level` is the
    sections' heading level."""
    doc = docstring(func, links)
    out = block("", signature(func, name), doc.text)
    heading = "#" * level
    params = [p for p in func.parameters if p.name not in ("self", "cls")]
    if params:
        with_default = any(p.default is not None for p in params)
        with_docs = any(doc.parameters.get(p.name) for p in params)
        header = (["Parameter", "Type"] + (["Default"] if with_default else [])
                  + (["Description"] if with_docs else []))
        rows = []
        for p in params:
            star = {"variadic positional": "*", "variadic keyword": "**"}.get(p.kind.value, "")
            row = [f"`{star}{p.name}`", links.type_md(str(p.annotation)) if p.annotation is not None else ""]
            if with_default:
                row.append(f"`{table_cell(str(p.default))}`" if p.default is not None else "")
            if with_docs:
                row.append(table_cell(doc.parameters.get(p.name, "")))
            rows.append(row)
        out += [f"{heading} Parameters", ""] + table(header, rows)
    if func.returns is not None:
        out += [f"{heading} Returns", "", links.type_md(str(func.returns), in_table=False), ""]
        if doc.returns:
            out += [doc.returns, ""]
    if doc.raises:
        out += [f"{heading} Raises", ""]
        for error, description in doc.raises:
            error = links.type_md(error, in_table=False)
            out.append(f"- {error}: {description}" if description else f"- {error}")
        out.append("")
    return out


def fields_table(cls, fields: list, attribute_docs: dict, links: Links) -> list:
    is_enum = any(str(b) == "Enum" for b in cls.bases)
    # A dataclass field's value is its default. Anywhere else it's whatever __init__ assigns: not shown.
    is_dataclass = any("dataclass" in str(d.value) for d in cls.decorators)
    descriptions = {f.name: mdx_text(f.docstring.value.replace("\n", " "), links) if f.docstring
                    else attribute_docs.get(f.name, "") for f in fields}
    with_docs = any(descriptions.values())

    if is_enum:
        heading, header = "Members", ["Member", "Value"]
    elif is_dataclass:
        heading, header = "Fields", ["Field", "Type", "Default"]
    else:
        heading, header = "Attributes", ["Attribute", "Type"]
    if with_docs:
        header.append("Description")

    rows = []
    for f in fields:
        row = [f"`{f.name}`"]
        if is_enum:
            row.append(f"`{table_cell(str(f.value))}`")
        else:
            row.append(links.type_md(str(f.annotation)) if f.annotation is not None else "")
            if is_dataclass:
                default = default_of(f)
                row.append(f"`{table_cell(default)}`" if default else "")
        if with_docs:
            row.append(table_cell(descriptions[f.name]))
        rows.append(row)
    return [f"## {heading}", ""] + table(header, rows)


def name_list(names: list, links: Links) -> list:
    """A Markdown list of names, each a link to its page if it has one."""
    return [f"- [`{n}`]({links.url(n)})" if n in links.group_of else f"- `{n}`" for n in names] + [""]


def class_body(cls, exported: set, links: Links, subclasses: list) -> list:
    doc = docstring(cls, links)
    out = block("", class_line(cls, exported), doc.text)

    # As TypeDoc's class pages have them.
    if bases := shown_bases(cls, exported):
        out += ["## Extends", ""] + name_list(bases, links)
    if subclasses:
        out += ["## Extended by", ""] + name_list(subclasses, links)

    fields, properties, methods = public_members(cls)
    if fields:
        out += fields_table(cls, fields, doc.attributes, links)
    if properties:
        out += ["## Properties", ""]
        for p in properties:
            out += block(f"### {p.name}", f"{p.name}: {p.annotation}", docstring(p, links).text)
            if p.annotation is not None:
                out += ["#### Type", "", links.type_md(str(p.annotation), in_table=False), ""]
    if methods:
        out += ["## Methods", ""]
        for m in methods:
            out += [f"### {m.name}()", ""] + callable_body(m, m.name, 4, links)
    return out


def summary(obj) -> str:
    """The docstring's first sentence, as plain text, or "" without one."""
    if not obj.docstring:
        return ""
    first = re.split(r"\n\s*\n", obj.docstring.value.strip())[0].replace("\n", " ")
    match = re.match(r"(.+?\.)(?<!e\.g\.)(?<!i\.e\.)(?:\s|$)", first)
    return (match.group(1) if match else first).replace("`", "")


def page(group: str, name: str, title: str, obj, body: list) -> dict:
    description = summary(obj) or f"{title} in the {PACKAGE} Python package."
    return {"path": f"{group}/{name.lower()}", "title": title, "description": description,
            "body": "\n".join(body).rstrip()}


def main(out_path: str, base: str) -> None:
    pkg = griffe.load(PACKAGE, resolve_aliases=True)
    names = list(pkg.exports or [])
    if not names:
        raise SystemExit(f"{PACKAGE} has no __all__")
    exported = set(names)
    objs = [target(pkg[name]) for name in names]

    grouped = {
        "functions": [o for o in objs if o.is_function],
        "exceptions": [o for o in objs if o.is_class and is_exception(o, pkg)],
        "constants": [o for o in objs if o.is_attribute],
    }
    grouped["classes"] = [o for o in objs if o.is_class and o not in grouped["exceptions"]]
    placed = [o for group in grouped.values() for o in group]
    unknown = [o.name for o in objs if o not in placed]
    if unknown:
        raise SystemExit(f"No rendering for: {unknown}")
    members = {}
    for c in grouped["classes"] + grouped["exceptions"]:
        fields, properties, methods = public_members(c)
        members[c.name] = {m.name: False for m in fields} | {m.name: True for m in properties + methods}
    links = Links(base, {o.name: group for group, objs in grouped.items() for o in objs}, members)
    titles = {o.name: f"{o.name}()" if group == "functions" else o.name
              for group, members in grouped.items() for o in members}

    pages = []
    for f in grouped["functions"]:
        pages.append(page("functions", f.name, titles[f.name], f, callable_body(f, f.name, 2, links)))
    all_classes = grouped["classes"] + grouped["exceptions"]
    subclasses = {c.name: sorted(s.name for s in all_classes if c.name in shown_bases(s, exported))
                  for c in all_classes}
    for group in ("classes", "exceptions"):
        for c in grouped[group]:
            pages.append(page(group, c.name, titles[c.name], c,
                              class_body(c, exported, links, subclasses[c.name])))
    for c in grouped["constants"]:
        pages.append(page("constants", c.name, titles[c.name], c,
                          block("", f"{c.name} = {c.value}", docstring(c, links).text)))

    # The overview: the package docstring, then every name by group, as the TypeScript module page has it.
    # A group with no names (0.3.0 has no constants) gets no heading.
    overview = []
    if doc := docstring(pkg, links).text:
        overview += [doc, ""]
    for group, label in GROUPS.items():
        if not grouped[group]:
            continue
        overview += [f"## {label}", ""]
        for o in sorted(grouped[group], key=lambda o: o.name.lower()):
            text = mdx_text(summary(o))
            overview.append(f"- [{titles[o.name]}]({links.url(o.name)})" + (f": {text}" if text else ""))
        overview.append("")

    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"overview": "\n".join(overview).rstrip(), "pages": pages}, f, indent=1)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: pngt_reference.py <out.json> <base route>")
    main(sys.argv[1], sys.argv[2].rstrip("/"))

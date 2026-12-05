"""Writes the body of the pngt Python reference page (MDX) from the installed `pngt` package.

Run by scripts/pngt-docs-sync.mjs, inside a venv holding `pngt` and `griffe`:

    python -I pngt_reference.py <out.mdx>

Every name in `pngt.__all__`, with its signature and docstring as written. Classes list their public
fields, properties and methods, inherited ones included (`Lap` from the unexported `LapMetadata`).
The sync script adds the frontmatter.
"""

import ast
import re
import sys

import griffe

PACKAGE = "pngt"

SECTION_TITLES = {
    "parameters": "Parameters",
    "other parameters": "Other parameters",
    "raises": "Raises",
    "returns": "Returns",
    "yields": "Yields",
}


def mdx_text(text: str) -> str:
    """Escapes what MDX would read as JSX or expressions, outside `code` spans."""
    parts = re.split(r"(`[^`]*`)", text)
    for i in range(0, len(parts), 2):
        parts[i] = (parts[i].replace("{", "\\{").replace("}", "\\}")
                    .replace("<", "&lt;").replace(">", "&gt;"))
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


def prose(text: str) -> str:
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
            out.append(mdx_text(paragraph))
    flush_code()
    return "\n\n".join(out)


def docstring(obj) -> tuple:
    """The docstring as Markdown, and its `Attributes:` section's descriptions by name, which go in the
    fields table. Parsed as Google style, which is how the package writes them."""
    if not obj.docstring:
        return "", {}
    out, attributes = [], {}
    for section in obj.docstring.parse("google", warnings=False):
        kind = section.kind.value
        if kind == "text":
            out.append(prose(section.value))
        elif kind == "attributes":
            attributes.update({a.name: a.description for a in section.value})
        elif kind in SECTION_TITLES:
            items = []
            for item in section.value:
                label = str(item.annotation) if kind == "raises" else getattr(item, "name", "")
                description = mdx_text(item.description.replace("\n", " "))
                items.append(f"- `{label}`: {description}" if label else f"- {description}")
            out.append(f"**{SECTION_TITLES[kind]}**\n\n" + "\n".join(items))
        else:
            raise SystemExit(f"{obj.path}: no rendering for a docstring {kind!r} section")
    return "\n\n".join(out), attributes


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


def class_line(cls, exported: set) -> str:
    bases = [str(b) for b in cls.bases if str(b) in exported or str(b) in ("Exception", "Enum")]
    return f"class {cls.name}({', '.join(bases)})" if bases else f"class {cls.name}"


def block(heading: str, code: str, doc: str) -> list:
    out = [heading, "", f"```python\n{code}\n```", ""]
    return out + [doc, ""] if doc else out


def fields_table(cls, fields: list, attribute_docs: dict) -> list:
    is_enum = any(str(b) == "Enum" for b in cls.bases)
    # A dataclass field's value is its default. Anywhere else it's whatever __init__ assigns: not shown.
    is_dataclass = any("dataclass" in str(d.value) for d in cls.decorators)
    descriptions = {f.name: f.docstring.value if f.docstring else attribute_docs.get(f.name, "")
                    for f in fields}
    with_docs = any(descriptions.values())

    if is_enum:
        header = ["Member", "Value"]
    elif is_dataclass:
        header = ["Field", "Type", "Default"]
    else:
        header = ["Attribute", "Type"]
    if with_docs:
        header.append("Description")

    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    for f in fields:
        row = [f"`{f.name}`"]
        if is_enum:
            row.append(f"`{table_cell(str(f.value))}`")
        else:
            row.append(f"`{table_cell(str(f.annotation))}`" if f.annotation is not None else "")
            if is_dataclass:
                default = default_of(f)
                row.append(f"`{table_cell(default)}`" if default else "")
        if with_docs:
            row.append(table_cell(mdx_text(descriptions[f.name].replace("\n", " "))))
        out.append("| " + " | ".join(row) + " |")
    return out + [""]


def render_class(cls, exported: set) -> list:
    doc, attribute_docs = docstring(cls)
    out = block(f"### {cls.name}", class_line(cls, exported), doc)

    members = [target(m) for name, m in cls.all_members.items() if not name.startswith("_")]
    fields = [m for m in members if m.is_attribute and "property" not in m.labels]
    properties = [m for m in members if m.is_attribute and "property" in m.labels]
    methods = [m for m in members if m.is_function]

    if fields:
        out += fields_table(cls, fields, attribute_docs)
    for p in properties:
        out += block(f"#### {cls.name}.{p.name}", f"{p.name}: {p.annotation}", docstring(p)[0])
    for m in methods:
        out += block(f"#### {cls.name}.{m.name}()", signature(m, m.name), docstring(m)[0])
    return out


def main(out_path: str) -> None:
    pkg = griffe.load(PACKAGE, resolve_aliases=True)
    names = list(pkg.exports or [])
    if not names:
        raise SystemExit(f"{PACKAGE} has no __all__")
    exported = set(names)
    objs = [target(pkg[name]) for name in names]

    functions = [o for o in objs if o.is_function]
    exceptions = [o for o in objs if o.is_class and is_exception(o, pkg)]
    classes = [o for o in objs if o.is_class and o not in exceptions]
    constants = [o for o in objs if o.is_attribute]
    unknown = [o.name for o in objs if o not in functions + classes + exceptions + constants]
    if unknown:
        raise SystemExit(f"No rendering for: {unknown}")

    out = []
    if doc := docstring(pkg)[0]:
        out += [doc, ""]

    out += ["## Functions", ""]
    for f in functions:
        out += block(f"### {f.name}()", signature(f, f.name), docstring(f)[0])

    out += ["## Classes", ""]
    for c in classes:
        out += render_class(c, exported)

    out += ["## Constants", ""]
    for c in constants:
        out += block(f"### {c.name}", f"{c.name} = {c.value}", docstring(c)[0])

    out += ["## Exceptions", ""]
    for e in exceptions:
        out += render_class(e, exported)

    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out).rstrip() + "\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: pngt_reference.py <out.mdx>")
    main(sys.argv[1])

// A TypeDoc plugin for the TypeScript reference: each page shows what its own type adds, as the Python
// reference does, without the noise TypeDoc adds around the error classes; and the pages fit the sidebar
// in astro.config.mjs, which lists both import paths' names together, by kind.
//
// - Constructors go. Readers never construct the library's errors, and the reader classes are exported
//   as types only.
// - Members inherited from elsewhere go: `message`, `stack` and `cause` from Error on every error class.
// - "Overrides", "Inherited from" and "Implementation of" notes go with them.
// - Every exported class must be an error, and /node may add only functions: the sidebar lists the
//   classes as Errors, and of /node, only its functions. Either failing stops the build.
// - Function pages are titled `open()`, as the Python reference's are.
// - What only `@pits_n_giggles/pngt/node` has, its `open(path)`, gets a "Node" badge in the sidebar and a
//   note on its page.

import {
  Converter,
  DeclarationReflection,
  PageEvent,
  ReflectionKind,
  SignatureReflection,
} from 'typedoc';

const NODE_MODULE = '@pits_n_giggles/pngt/node';

/** @param {import('typedoc').Application} app */
export function load(app) {
  // Removed when resolving starts: the members are converted by then, inherited ones already marked,
  // and TypeDoc hasn't yet sorted them into the groups (Constructors, Properties, ...) pages render from.
  app.converter.on(
    Converter.EVENT_RESOLVE_BEGIN,
    (context) => {
      const { project } = context;
      for (const reflection of project.getReflectionsByKind(ReflectionKind.Constructor)) {
        project.removeReflection(reflection);
      }
      for (const reflection of Object.values(project.reflections)) {
        if (reflection instanceof DeclarationReflection && reflection.inheritedFrom) {
          project.removeReflection(reflection);
        }
      }
      const nodeModule = project.getChildByName(NODE_MODULE);
      for (const child of nodeModule?.children ?? []) {
        if (!child.kindOf(ReflectionKind.Function | ReflectionKind.Reference)) {
          throw new Error(`typedoc/plugin.mjs: ${NODE_MODULE} adds ${child.name}, which isn't a function, ` +
            'but the sidebar lists only its functions. Add its folder to the TypeScript group in astro.config.mjs.');
        }
      }
      for (const reflection of project.getReflectionsByKind(ReflectionKind.Class)) {
        if (!isError(reflection)) {
          throw new Error(`typedoc/plugin.mjs: ${reflection.getFullName()} isn't an Error, but the sidebar ` +
            'lists classes as Errors. Change the TypeScript group in astro.config.mjs.');
        }
      }
    },
    100,
  );

  // The notes are cleared last, once TypeDoc has filled them in.
  app.converter.on(
    Converter.EVENT_RESOLVE_END,
    (context) => {
      for (const reflection of Object.values(context.project.reflections)) {
        if (reflection instanceof DeclarationReflection || reflection instanceof SignatureReflection) {
          reflection.overwrites = undefined;
          reflection.implementationOf = undefined;
          reflection.inheritedFrom = undefined;
        }
      }
    },
    -100,
  );

  // After starlight-typedoc has put the frontmatter on the page (at the default priority).
  app.renderer.on(
    PageEvent.END,
    (page) => {
      const model = page.model;
      if (!page.contents || !(model instanceof DeclarationReflection) || model.kindOf(ReflectionKind.Module)) {
        return;
      }
      const match = page.contents.match(/^---\n([\s\S]*?)\n---\n/);
      if (!match) throw new Error(`typedoc/plugin.mjs: no frontmatter on ${page.url}`);
      let frontmatter = match[1];
      let body = page.contents.slice(match[0].length);

      if (model.kindOf(ReflectionKind.Function)) {
        frontmatter = frontmatter.replace(/^title: .*$/m, `title: ${JSON.stringify(`${model.name}()`)}`);
      }
      if (moduleOf(model)?.name === NODE_MODULE) {
        frontmatter += '\nsidebar:\n  badge:\n    text: Node\n    variant: note';
        body = `\n:::note[Node only]\nImport it from \`${NODE_MODULE}\`.\n:::\n${body}`;
      }
      page.contents = `---\n${frontmatter}\n---\n${body}`;
    },
    -100,
  );
}

/** Whether a class extends Error, directly or through another class of the package. */
function isError(reflection) {
  for (const type of reflection.extendedTypes ?? []) {
    if (type.name === 'Error') return true;
    if (type.reflection instanceof DeclarationReflection && isError(type.reflection)) return true;
  }
  return false;
}

function moduleOf(reflection) {
  let parent = reflection.parent;
  while (parent && !parent.kindOf(ReflectionKind.Module)) parent = parent.parent;
  return parent;
}

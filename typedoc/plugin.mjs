// A TypeDoc plugin for the TypeScript reference: each page shows what its own type adds, as the Python
// reference does, without the noise TypeDoc adds around the error classes; and the pages fit the sidebar
// in astro.config.mjs, which lists both import paths' names together, by kind.
//
// - Constructors go. Readers never construct the library's errors, and the reader classes are exported
//   as types only.
// - Members inherited from elsewhere go: `message`, `stack` and `cause` from Error on every error class.
// - "Overrides", "Inherited from" and "Implementation of" notes go with them.
// - Every export must be of a kind the sidebar lists (functions, interfaces, type aliases and classes;
//   of /node, only functions), and every class an error, as the sidebar lists classes as Errors.
//   Either failing stops the build.
// - A comment's `@throws` tags become one "Throws" list, as the Python reference's Raises is.
// - A `{@link}` TypeDoc can't resolve stops the build. It would render as plain text, and
//   starlight-typedoc doesn't run TypeDoc's own link validation.
// - Function pages are titled `open()`, as the Python reference's are.
// - What only `@pits_n_giggles/pngt/node` has, its `open(path)`, gets a "Node" badge in the sidebar and a
//   note on its page.

import {
  CommentTag,
  Converter,
  DeclarationReflection,
  PageEvent,
  ReflectionKind,
  SignatureReflection,
} from 'typedoc';

const NODE_MODULE = '@pits_n_giggles/pngt/node';

// What the TypeScript group in astro.config.mjs lists of each import path, by the folders TypeDoc writes
// each kind to. Anything else stops the build, rather than leaving pages the sidebar doesn't reach.
const SIDEBAR = {
  '@pits_n_giggles/pngt': {
    kinds: ReflectionKind.Function | ReflectionKind.Interface | ReflectionKind.TypeAlias | ReflectionKind.Class,
    listed: 'functions, interfaces, type aliases and classes',
  },
  [NODE_MODULE]: { kinds: ReflectionKind.Function, listed: 'functions' },
};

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
      for (const [moduleName, { kinds, listed }] of Object.entries(SIDEBAR)) {
        const module = project.getChildByName(moduleName);
        if (!module) throw new Error(`typedoc/plugin.mjs: no module ${moduleName}`);
        for (const child of module.children ?? []) {
          if (!child.kindOf(kinds | ReflectionKind.Reference)) {
            throw new Error(`typedoc/plugin.mjs: ${moduleName} exports ${child.name}, a ` +
              `${ReflectionKind.singularString(child.kind)}, but the sidebar lists only its ${listed}. ` +
              'Add its folder to the TypeScript group in astro.config.mjs, and its kind here.');
          }
        }
      }
      for (const reflection of Object.values(project.reflections)) {
        if (reflection.comment) mergeThrows(reflection.comment);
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

  // After TypeDoc resolves links (its LinkResolverPlugin, at -300): one without a target names nothing
  // in the package. Checked while converting, as TypeDoc logs an error thrown while rendering and carries
  // on, so the build would pass.
  app.converter.on(
    Converter.EVENT_RESOLVE_END,
    (context) => {
      const unresolved = [];
      for (const reflection of Object.values(context.project.reflections)) {
        const comment = reflection.comment;
        if (!comment) continue;
        for (const part of [...comment.summary, ...comment.blockTags.flatMap((tag) => tag.content)]) {
          if (part.kind === 'inline-tag' && part.tag.startsWith('@link') && part.target === undefined) {
            unresolved.push(`{${part.tag} ${part.text}} in ${reflection.getFullName()}`);
          }
        }
      }
      if (unresolved.length) {
        throw new Error(`typedoc/plugin.mjs: links that name nothing in the package:\n  ${unresolved.join('\n  ')}`);
      }
    },
    -400,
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

/**
 * A comment's `@throws` tags as one, a list with an item per tag, where the first was. TypeDoc gives
 * each its own "Throws" heading; one heading over a list reads as the Python reference's Raises.
 */
function mergeThrows(comment) {
  const throws = comment.blockTags.filter((tag) => tag.tag === '@throws');
  if (!throws.length) return;
  const content = throws.flatMap((tag, i) => [
    { kind: 'text', text: i ? '\n- ' : '- ' },
    // A description's line breaks would end its list item.
    ...tag.content.map((part) => (part.kind === 'text' ? { ...part, text: part.text.replace(/\s*\n\s*/g, ' ') } : part)),
  ]);
  const first = comment.blockTags.indexOf(throws[0]);
  comment.blockTags = comment.blockTags.filter((tag) => tag.tag !== '@throws');
  comment.blockTags.splice(first, 0, new CommentTag('@throws', content));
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

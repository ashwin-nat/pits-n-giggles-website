// A TypeDoc plugin for the TypeScript reference: each page shows what its own type adds, as the Python
// reference does, without the noise TypeDoc adds around the error classes.
//
// - Constructors go. Readers never construct the library's errors, and the reader classes are exported
//   as types only.
// - Members inherited from elsewhere go: `message`, `stack` and `cause` from Error on every error class.
// - "Overrides", "Inherited from" and "Implementation of" notes go with them.

import { Converter, DeclarationReflection, ReflectionKind, SignatureReflection } from 'typedoc';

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
}

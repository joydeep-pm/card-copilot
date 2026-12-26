/**
 * Rewrites `import { Star } from 'phosphor-react-native'` to load only that icon's file, and does the
 * same for date-fns. Metro does not drop unused exports, so the package index pulls in every icon.
 */
const PACKAGES = {
  'phosphor-react-native': (name) => `phosphor-react-native/src/icons/${name}`,
  'date-fns': (name) => `date-fns/${name}`,
};

module.exports = function directImports({ types: t }) {
  return {
    name: 'direct-imports',
    visitor: {
      ImportDeclaration(path) {
        const toFile = PACKAGES[path.node.source.value];
        if (!toFile || path.node.importKind === 'type') return;
        const { specifiers } = path.node;
        // Leave namespace, default and mixed type imports as they are.
        if (!specifiers.length || !specifiers.every((s) => t.isImportSpecifier(s) && s.importKind !== 'type')) return;
        path.replaceWithMultiple(
          specifiers.map((s) => t.importDeclaration([s], t.stringLiteral(toFile(s.imported.name))))
        );
      },
    },
  };
};

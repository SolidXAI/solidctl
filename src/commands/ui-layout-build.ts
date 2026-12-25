import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import ts from 'typescript';

const wiringHelp = 'Use the standard SolidX UI wiring: eager default *.ui-module.ts imports in src/solid-ui-modules.ts, createSolidUiModuleRuntime(solidUiModules), and getSolidRoutes({ ...solidUiModuleRuntime.routes, layoutId: import.meta.env.VITE_SOLIDX_LAYOUT }) returned through useRoutes(routes) in AppRoutes.tsx.';

function unsupported(message: string): never {
  throw new Error(`Layout-targeted UI build is unsupported: ${message}\n${wiringHelp}`);
}

function readSource(filename: string): ts.SourceFile {
  if (!fs.existsSync(filename)) unsupported(`missing ${filename}`);
  return ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function unwrap(node: ts.Expression): ts.Expression {
  while (ts.isSatisfiesExpression(node) || ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

function declaration(source: ts.SourceFile, name: string): ts.Expression {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const item of statement.declarationList.declarations) {
      if (ts.isIdentifier(item.name) && item.name.text === name && item.initializer) return unwrap(item.initializer);
    }
  }
  return unsupported(`cannot resolve ${name} in ${source.fileName}`);
}

function property(object: ts.Expression, name: string): ts.Expression | undefined {
  if (!ts.isObjectLiteralExpression(object)) unsupported('expected a literal object');
  const item = object.properties.find((item) => ts.isPropertyAssignment(item) &&
    (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) && item.name.text === name);
  return item && ts.isPropertyAssignment(item) ? unwrap(item.initializer) : undefined;
}

function textIs(expression: ts.Node | undefined, text: string): boolean {
  return expression?.getText().replace(/\s/g, '') === text.replace(/\s/g, '');
}

function imported(source: ts.SourceFile, module: string, symbol: string): boolean {
  return source.statements.some((statement) => ts.isImportDeclaration(statement) &&
    ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === module &&
    statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings) &&
    statement.importClause.namedBindings.elements.some((item) => item.name.text === symbol && !item.propertyName));
}

function call(expression: ts.Expression, name: string, arg: string): boolean {
  return ts.isCallExpression(expression) && textIs(expression.expression, name) &&
    expression.arguments.length === 1 && textIs(expression.arguments[0], arg);
}

/** Static preflight only: never execute browser modules to discover a layout. */
export function validateUiLayoutBuild(uiDir: string, layoutId: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(layoutId)) throw new Error('--layout must be a named layout ID in kebab-case');

  const localRequire = createRequire(path.join(uiDir, 'package.json'));
  let entry: string;
  try {
    entry = localRequire.resolve('@solidxai/core-ui');
  } catch {
    return unsupported('install a core-ui version supporting SolidRoutesOptions.layoutId');
  }
  const typesPath = path.join(path.dirname(entry), 'routes', 'types.d.ts');
  const routesPath = path.join(path.dirname(entry), 'routes', 'solidRoutes.js');
  if (!fs.existsSync(typesPath) || !fs.existsSync(routesPath) ||
      !/\blayoutId\??\s*:/.test(fs.readFileSync(typesPath, 'utf8')) ||
      !/\blayoutId\b/.test(fs.readFileSync(routesPath, 'utf8'))) {
    unsupported('the installed core-ui does not support layoutId; upgrade core-ui first');
  }

  const viteConfigs = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts']
    .map((extension) => path.join(uiDir, `vite.config.${extension}`)).filter(fs.existsSync);
  if (viteConfigs.length !== 1 || !viteConfigs[0].endsWith('.ts')) {
    unsupported('this first version requires a single vite.config.ts');
  }
  const viteConfig = readSource(viteConfigs[0]);
  const inspectConfig = (node: ts.Node) => {
    // These can change the build entry or prevent Vite from embedding the CLI's
    // target environment variable. Do not guess at custom configurations.
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
        ['envPrefix', 'define', 'root', 'input'].includes(node.name.text)) {
      unsupported(`vite.config.ts customizes ${node.name.text}; targeted builds require the standard Vite entry/environment wiring`);
    }
    ts.forEachChild(node, inspectConfig);
  };
  inspectConfig(viteConfig);

  const htmlPath = path.join(uiDir, 'index.html');
  if (!fs.existsSync(htmlPath)) unsupported('missing index.html');
  const scripts = [...fs.readFileSync(htmlPath, 'utf8').matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)]
    .map((match) => match[0]).filter((script) => /\btype\s*=\s*["']module["']/i.test(script));
  if (scripts.length !== 1 || !/\bsrc\s*=\s*["']\/src\/main\.tsx["']/i.test(scripts[0])) {
    unsupported('index.html must use one module entry at /src/main.tsx');
  }
  const main = readSource(path.join(uiDir, 'src', 'main.tsx'));
  if (!main.statements.some((statement) => ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === './App' &&
      statement.importClause?.name?.text === 'App')) {
    unsupported('src/main.tsx must import the existing App from ./App');
  }

  const aggregation = readSource(path.join(uiDir, 'src', 'solid-ui-modules.ts'));
  for (const symbol of ['getSolidUiModules', 'createSolidUiModuleRuntime']) {
    if (!imported(aggregation, '@solidxai/core-ui', symbol)) unsupported(`missing ${symbol} import`);
  }
  const glob = declaration(aggregation, 'moduleImports');
  if (!ts.isCallExpression(glob) || !textIs(glob.expression, 'import.meta.glob') || glob.arguments.length !== 2 ||
      !ts.isStringLiteral(glob.arguments[0]) || glob.arguments[0].text !== './*/*.ui-module.ts' ||
      !textIs(property(glob.arguments[1], 'eager'), 'true') ||
      !['"default"', "'default'"].includes(property(glob.arguments[1], 'import')?.getText() ?? '')) {
    unsupported('module discovery differs from the standard eager default-import glob');
  }
  if (!call(declaration(aggregation, 'solidUiModules'), 'getSolidUiModules', 'moduleImports') ||
      !call(declaration(aggregation, 'solidUiModuleRuntime'), 'createSolidUiModuleRuntime', 'solidUiModules')) {
    unsupported('module runtime does not aggregate the discovered modules directly');
  }

  const router = readSource(path.join(uiDir, 'src', 'AppRoutes.tsx'));
  if (!imported(router, '@solidxai/core-ui', 'getSolidRoutes') ||
      !imported(router, './solid-ui-modules', 'solidUiModuleRuntime') ||
      !imported(router, 'react-router', 'useRoutes')) unsupported('AppRoutes imports differ from the standard router');
  const fn = router.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'AppRoutes');
  if (!fn?.body || fn.body.statements.length !== 2) unsupported('AppRoutes must contain only route assembly and useRoutes');
  const statement = fn.body.statements[0];
  const returned = fn.body.statements[1];
  if (!ts.isVariableStatement(statement) || statement.declarationList.declarations.length !== 1 ||
      !ts.isReturnStatement(returned) || !returned.expression) unsupported('AppRoutes must return useRoutes(routes)');
  const assembled = statement.declarationList.declarations[0];
  if (!ts.isIdentifier(assembled.name) || !assembled.initializer ||
      !call(returned.expression, 'useRoutes', assembled.name.text)) unsupported('AppRoutes must return the assembled routes directly');
  const invocation = unwrap(assembled.initializer);
  if (!ts.isCallExpression(invocation) || !textIs(invocation.expression, 'getSolidRoutes') || invocation.arguments.length !== 1) {
    unsupported('AppRoutes must call getSolidRoutes with one options object');
  }
  const options = unwrap(invocation.arguments[0]);
  if (!ts.isObjectLiteralExpression(options) || options.properties.length < 2 ||
      !ts.isSpreadAssignment(options.properties[0]) || !textIs(options.properties[0].expression, 'solidUiModuleRuntime.routes') ||
      options.properties.slice(1).some((item) => !ts.isPropertyAssignment(item) ||
        !ts.isIdentifier(item.name) || !['layoutDiscoveryMode', 'layoutId'].includes(item.name.text)) ||
      options.properties.filter((item) => ts.isPropertyAssignment(item) && ts.isIdentifier(item.name) && item.name.text === 'layoutId').length !== 1 ||
      !textIs(property(options, 'layoutId'), 'import.meta.env.VITE_SOLIDX_LAYOUT')) {
    unsupported('AppRoutes must pass the aggregated routes and the build-time layoutId without additional overrides');
  }

  const app = readSource(path.join(uiDir, 'src', 'App.tsx'));
  if (!imported(app, './AppRoutes', 'AppRoutes') || !imported(app, '@solidxai/core-ui', 'AppEventListener')) {
    unsupported('App.tsx must use the standard AppRoutes and AppEventListener');
  }
  let routers = 0;
  let listeners = 0;
  const inspectApp = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      if (textIs(node.tagName, 'AppRoutes')) routers += 1;
      if (textIs(node.tagName, 'AppEventListener')) {
        listeners += 1;
        const enabled = node.attributes.properties.find((attribute) => ts.isJsxAttribute(attribute) && textIs(attribute.name, 'studioEnabled'));
        if (!enabled || !ts.isJsxAttribute(enabled) || !enabled.initializer || !ts.isJsxExpression(enabled.initializer) ||
            !textIs(enabled.initializer.expression, '!import.meta.env.VITE_SOLIDX_LAYOUT')) {
          unsupported('AppEventListener must set studioEnabled={!import.meta.env.VITE_SOLIDX_LAYOUT}');
        }
      }
    }
    ts.forEachChild(node, inspectApp);
  };
  inspectApp(app);
  if (routers !== 1 || listeners !== 1) unsupported('App.tsx must mount one AppRoutes and one AppEventListener');

  const ids = new Set<string>();
  const src = path.join(uiDir, 'src');
  for (const folder of fs.readdirSync(src, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    // Match precisely the same glob used by the module aggregator, including manifests
    // whose filename differs from their directory name.
    for (const filename of fs.readdirSync(path.join(src, folder.name)).filter((name) => name.endsWith('.ui-module.ts'))) {
      const manifest = readSource(path.join(src, folder.name, filename));
      const exported = manifest.statements.find((item): item is ts.ExportAssignment => ts.isExportAssignment(item) && !item.isExportEquals);
      if (!exported) unsupported(`missing default module export in ${manifest.fileName}`);
      const object = ts.isIdentifier(exported.expression) ? declaration(manifest, exported.expression.text) : unwrap(exported.expression);
      const layouts = property(object, 'layouts');
      if (!layouts) continue;
      if (!ts.isArrayLiteralExpression(layouts)) unsupported(`layouts must be an inline array in ${manifest.fileName}`);
      for (const item of layouts.elements) {
        const id = property(unwrap(item), 'id');
        if (!id || !ts.isStringLiteral(id)) unsupported(`layout IDs must be inline string literals in ${manifest.fileName}`);
        if (ids.has(id.text)) throw new Error(`Duplicate Solid UI layout id "${id.text}"`);
        ids.add(id.text);
      }
    }
  }
  if (!ids.has(layoutId)) throw new Error(`Unknown Solid UI layout "${layoutId}". Available layouts: ${[...ids].sort().join(', ') || 'none'}`);
}

export function validateUiBuildScript(uiDir: string): void {
  const pkg = JSON.parse(fs.readFileSync(path.join(uiDir, 'package.json'), 'utf8'));
  if (!/^(?:tsc\s+-b\s*&&\s*)?vite\s+build\s*$/.test(pkg.scripts?.build ?? '')) {
    unsupported('this first version supports build scripts "vite build" or "tsc -b && vite build"');
  }
}

export function resolveUiOutDir(uiDir: string, outDir: string): string {
  if (!outDir.trim()) throw new Error('--out-dir cannot be empty');
  const resolved = path.resolve(uiDir, outDir);
  const relative = path.relative(uiDir, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) ||
      ['src', 'public', 'node_modules', '.git'].includes(relative.split(path.sep)[0]) ||
      (fs.existsSync(resolved) && !fs.statSync(resolved).isDirectory())) {
    throw new Error('--out-dir must be an output directory inside solid-ui, outside src, public and node_modules');
  }
  // A symlink must not turn an apparently safe output path into a source folder
  // (or a directory outside the UI) when Vite empties it before writing.
  let ancestor = resolved;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const realTarget = path.resolve(fs.realpathSync(ancestor), path.relative(ancestor, resolved));
  const realRelative = path.relative(fs.realpathSync(uiDir), realTarget);
  if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative) ||
      ['src', 'public', 'node_modules', '.git'].includes(realRelative.split(path.sep)[0])) {
    throw new Error('--out-dir resolves through a symlink to an unsafe output directory');
  }
  return relative;
}

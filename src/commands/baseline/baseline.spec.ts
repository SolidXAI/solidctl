import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import {
  boilerplateMutation,
  loadBoilerplateFiles,
} from './helpers/boilerplate-file';
import { latestBaseline, mutations } from './mutations';
import { readRecord, writeRecord } from './record';
import {
  applyMutations,
  currentBaseline,
  evaluate,
  isPending,
  recordApplied,
  recordSkipped,
  select,
} from './runner';
import type { MutationContext } from './types';

const templates = path.join(__dirname, '..', '..', '..', 'templates');
const NODE = 'v22.23.5';

describe('solidctl baseline', () => {
  let root: string;
  let lines: string[];

  const write = (file: string, content: unknown) =>
    fs.outputFileSync(
      path.join(root, file),
      typeof content === 'string'
        ? content
        : JSON.stringify(content, null, 2) + '\n',
    );
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
  const readPkg = (folder: string) =>
    JSON.parse(read(`${folder}/package.json`)) as Record<
      string,
      Record<string, string>
    >;
  const context = (extra: Partial<MutationContext> = {}): MutationContext => ({
    root,
    apiDir: path.join(root, 'solid-api'),
    uiDir: path.join(root, 'solid-ui'),
    dryRun: false,
    nodeVersion: NODE,
    log: (line) => lines.push(line),
    ...extra,
  });
  const states = (ctx = context()) =>
    Object.fromEntries(
      evaluate(ctx).map(({ mutation, state }) => [mutation.id, state]),
    );
  const snapshot = () =>
    Object.fromEntries(
      (fs.readdirSync(root, { recursive: true }) as string[])
        .filter((file) => fs.statSync(path.join(root, file)).isFile())
        .sort()
        .map((file) => [file, read(file)]),
    );
  const applyAll = (ctx = context(), request = {}) => {
    const statuses = evaluate(ctx);
    const { selected } = select(statuses, request);
    const folders = applyMutations(ctx, statuses, selected);
    if (!ctx.dryRun) recordApplied(ctx, selected, '0.0.0-test');
    return folders;
  };

  /** A project as create-app made it before the security releases. */
  function oldProject() {
    write('solid-api/package.json', {
      name: 'api',
      dependencies: {
        '@solidxai/core': '^0.1.2',
        '@angular-devkit/core': '^18.0.3',
        axios: '^1.7.0',
        bcrypt: '^5.1.1',
        handlebars: '^4.7.8',
        mongoose: '^8.7.0',
        nodemailer: '^6.9.13',
        typeorm: '^0.3.20',
        uuid: '^9.0.1',
        xlsx: '^0.18.5',
      },
      devDependencies: { '@types/uuid': '^9.0.8' },
    });
    write(
      'solid-api/src/main.ts',
      `import * as XLSX from 'xlsx';\nexport const x = XLSX;\n`,
    );
    write('solid-ui/package.json', {
      name: 'ui',
      scripts: { 'sync-themes': 'copyfiles -u 5 "a/**/*" public/themes' },
      dependencies: {
        '@reduxjs/toolkit': '^1.9.7',
        '@solidxai/core-ui':
          'file:local_packages/solidxai-core-ui-0.1.24-beta.2.tgz',
        react: '18.2.0',
        'react-dom': '18.2.0',
        'react-redux': '^8.1.2',
        'react-router-dom': '^7.13.0',
      },
      devDependencies: {
        '@types/react': '18.2.45',
        autoprefixer: '^10.4.0',
        copyfiles: '^2.4.1',
        eslint: '^9.39.1',
        tailwindcss: '^3.4.19',
        typescript: '~5.9.3',
        vite: '^7.2.4',
      },
    });
    write(
      'solid-ui/tsconfig.app.json',
      '{\n  "compilerOptions": {\n    "baseUrl": ".",\n    "strict": true\n  }\n}\n',
    );
    write(
      'solid-ui/postcss.config.js',
      'export default {\n  plugins: {\n    tailwindcss: {},\n    autoprefixer: {},\n  },\n};\n',
    );
    write(
      'solid-ui/tailwind.config.js',
      'export default {\n  content: ["./src/**/*.tsx"],\n  corePlugins: { preflight: false },\n  theme: { extend: { colors: { brand: "#123456" } } },\n  plugins: [],\n};\n',
    );
    write(
      'solid-ui/src/index.css',
      '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n.mine { color: red; }\n',
    );
    write(
      'solid-ui/src/App.tsx',
      `import { useRef } from 'react';\nimport { RouterProvider, useNavigate } from 'react-router-dom';\nexport const App = () => { const r = useRef<HTMLDivElement>(); useNavigate(); return <div className="shadow" ref={r}><RouterProvider /></div>; };\n`,
    );
  }

  function newProject() {
    for (const kind of ['api', 'ui']) {
      fs.copySync(
        path.join(templates, `${kind}-template`),
        path.join(root, `solid-${kind}`),
        {
          // .npmignore keeps the lockfile out of the published templates too.
          filter: (source) =>
            !/(node_modules|package-lock\.json|[\\/]dist|[\\/]public)$/.test(
              source,
            ),
        },
      );
      const pkg = readPkg(`solid-${kind}`);
      for (const section of ['dependencies', 'devDependencies']) {
        for (const name of Object.keys(pkg[section]))
          if (name.startsWith('@solidxai/')) pkg[section][name] = 'beta';
      }
      write(`solid-${kind}/package.json`, pkg);
    }
    writeRecord(root, {
      baseline: latestBaseline,
      createdAt: latestBaseline,
      applied: [],
      skipped: [],
    });
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-baseline-'));
    lines = [];
  });
  afterEach(() => fs.removeSync(root));

  it('numbers baselines 1, 2, 3, ... and only requires earlier ones', () => {
    expect(mutations.map(({ id }) => id)).toEqual(
      mutations.map((_, index) => index + 1),
    );
    for (const { id, requires = [] } of mutations)
      expect(requires.every((needed) => needed < id)).toBe(true);
  });

  it('finds nothing to do in a project fresh from create-app', () => {
    newProject();
    const pending = evaluate(context())
      .filter(isPending)
      .map(({ mutation, changes, manual }) => ({
        id: mutation.id,
        changes,
        manual,
      }));
    expect(pending).toEqual([]);
  });

  it('brings an old project to the latest baseline, once', () => {
    oldProject();
    expect(currentBaseline(evaluate(context()))).toBe(0);
    expect(applyAll().sort()).toEqual(['solid-api', 'solid-ui']);
    expect(currentBaseline(evaluate(context()))).toBe(latestBaseline);
    expect(readRecord(root)).toMatchObject({ baseline: latestBaseline });

    const ui = readPkg('solid-ui');
    expect(ui.dependencies).toMatchObject({
      react: '^19.2.7',
      'react-router': '^8.5.4',
      '@solidxai/core-ui': '^0.1.24-beta.11',
    });
    expect(ui.dependencies['react-router-dom']).toBeUndefined();
    expect(read('solid-ui/src/App.tsx')).toContain(`from 'react-router/dom'`);
    expect(read('solid-ui/src/App.tsx')).toContain('className="shadow-sm"');
    expect(read('solid-ui/src/App.tsx')).toContain(
      'useRef<HTMLDivElement>(undefined)',
    );
    expect(read('solid-ui/src/index.css')).toContain('--color-brand: #123456;');
    expect(read('solid-ui/src/index.css')).toContain('.mine { color: red; }');
    expect(fs.existsSync(path.join(root, 'solid-ui/tailwind.config.js'))).toBe(
      false,
    );

    const api = readPkg('solid-api');
    expect(api.dependencies).toMatchObject({
      bcrypt: '^6.0.0',
      '@solidxai/core': '^0.1.24-beta.2',
      '@angular-devkit/core': '^18.0.3',
    });
    expect(api.dependencies.mongoose).toBeUndefined();
    expect(api.dependencies.xlsx).toBe('^0.18.5'); // still imported

    const after = snapshot();
    expect(applyAll()).toEqual([]);
    expect(snapshot()).toEqual(after);
  });

  it('gives the same result in steps as in one go', () => {
    oldProject();
    for (const target of [2, 4, 7, latestBaseline])
      applyAll(context(), { target });
    const steps = { ...snapshot(), 'solidx-baseline.json': '' };
    fs.emptyDirSync(root);
    oldProject();
    applyAll();
    expect({ ...snapshot(), 'solidx-baseline.json': '' }).toEqual(steps);
  });

  it('writes nothing on a dry run', () => {
    oldProject();
    const before = snapshot();
    applyAll(context({ dryRun: true }));
    expect(snapshot()).toEqual(before);
    expect(lines.join('\n')).toContain('would');
  });

  it('never lowers a version or drops an override the project already has', () => {
    newProject();
    const api = readPkg('solid-api') as any;
    api.dependencies.axios = '^1.99.0';
    api.overrides.qs = '^6.99.0';
    api.overrides.mine = '1.0.0';
    delete api.overrides.multer;
    write('solid-api/package.json', api);
    applyAll();
    const after = readPkg('solid-api');
    expect(after.dependencies.axios).toBe('^1.99.0');
    expect(after.overrides).toMatchObject({
      qs: '^6.99.0',
      mine: '1.0.0',
      multer: '^2.5.0',
    });
  });

  it('does not point an override at a dependency the project does not have', () => {
    oldProject();
    const api = readPkg('solid-api');
    delete api.dependencies.handlebars;
    write('solid-api/package.json', api);
    applyAll();
    expect(readPkg('solid-api').overrides.handlebars).toBe('^4.7.10');
  });

  it('blocks on an old Node version and on code a person must change', () => {
    oldProject();
    write(
      'solid-ui/src/legacy.tsx',
      `import ReactDOM from 'react-dom';\nReactDOM.render(null, document.body);\n`,
    );
    const byId = new Map(
      evaluate(context({ nodeVersion: 'v22.14.0' })).map((status) => [
        status.mutation.id,
        status,
      ]),
    );
    expect(byId.get(8)).toMatchObject({ state: 'manual' });
    expect(byId.get(8)!.manual.join()).toContain('ReactDOM.render');
    expect(byId.get(9)!.manual.join()).toContain('v22.14.0');
    expect(byId.get(7)!.state).toBe('ready');
  });

  it('remembers a skipped baseline and holds back what needs it', () => {
    oldProject();
    recordSkipped(context(), [8], 'React 18 until the rewrite');
    const statuses = evaluate(context());
    expect(statuses.find(({ mutation }) => mutation.id === 8)).toMatchObject({
      state: 'skipped',
      reason: 'React 18 until the rewrite',
    });
    const { selected, heldBack } = select(statuses);
    expect(selected.map(({ mutation }) => mutation.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 10,
    ]);
    expect(
      heldBack.map(({ status, needs }) => [status.mutation.id, needs]),
    ).toEqual([[9, 8]]);
    expect(() => select(statuses, { only: [9] })).toThrow('needs baseline 8');
    expect(() => select(statuses, { only: [99] })).toThrow('no baseline 99');

    applyAll();
    expect(readPkg('solid-ui').dependencies.react).toBe('18.2.0');
    applyAll(context(), { only: [8] });
    expect(states()[8]).toBe('applied');
    expect(readRecord(root)!.skipped).toEqual([]);
  });

  it('notices when applied work was undone', () => {
    oldProject();
    applyAll();
    const ui = readPkg('solid-ui');
    ui.dependencies.react = '18.2.0';
    write('solid-ui/package.json', ui);
    expect(
      evaluate(context()).find(({ mutation }) => mutation.id === 8),
    ).toMatchObject({ state: 'ready', undone: true });
  });

  it('works on a real project that is not in the record, and keeps git reviewable', () => {
    oldProject();
    execFileSync('git', ['init', '-q'], { cwd: root });
    applyAll();
    const untracked = execFileSync('git', ['status', '--porcelain', '-uall'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(untracked).not.toContain('.bak');
  });

  describe('boilerplate files', () => {
    const v1 = 'a\nb\nc\nd\ne\nf\n';
    const v2 = 'a\nb\nc2\nd\ne\nf\n';
    const v3 = 'a\nb\nc3\nd\ne\nf\n';
    const file = 'solid-api/src/boot.ts';
    let payload: string;
    const two = () =>
      [11, 12].map((id) =>
        boilerplateMutation({ id, title: `b${id}`, why: 'test' }, payload),
      );
    const run = (extra: Partial<MutationContext> = {}) => {
      const ctx = context(extra);
      const statuses = evaluate(ctx, { mutations: two() });
      const { selected } = select(statuses);
      applyMutations(ctx, statuses, selected);
      if (!ctx.dryRun) recordApplied(ctx, selected, '0', { mutations: two() });
      return statuses.map(({ state }) => state);
    };
    const now = () =>
      evaluate(context(), { mutations: two() }).map(({ state }) => state);

    beforeEach(() => {
      oldProject();
      payload = path.join(root, '..', `${path.basename(root)}-files`);
      fs.outputFileSync(path.join(payload, '0011/before', file), v1);
      fs.outputFileSync(path.join(payload, '0011/after', file), v2);
      fs.outputFileSync(path.join(payload, '0012/before', file), v2);
      fs.outputFileSync(path.join(payload, '0012/after', file), v3);
    });
    afterEach(() => fs.removeSync(payload));

    it('replaces an untouched file through two changes to the same line', () => {
      write(file, v1);
      expect(run()).toEqual(['ready', 'ready']);
      expect(read(file)).toBe(v3);
      expect(now()).toEqual(['applied', 'applied']);
    });

    it("keeps the project's own edits", () => {
      write(file, v1.replace('f\n', 'f\nmine\n'));
      run();
      expect(read(file)).toBe(v3.replace('f\n', 'f\nmine\n'));
      write(file, 'rewritten later\n');
      expect(now()).toEqual(['applied', 'applied']);
    });

    it('leaves a conflicting file alone', () => {
      const own = v1.replace('c\n', 'my own c\n');
      write(file, own);
      expect(now()).toEqual(['manual', 'manual']);
      expect(read(file)).toBe(own);
    });

    it('previews both changes on a dry run and keeps Windows line endings', () => {
      const crlf = v1.replace(/\n/g, '\r\n');
      write(file, crlf);
      run({ dryRun: true });
      expect(read(file)).toBe(crlf);
      expect(lines).toEqual(expect.arrayContaining(['  + c2', '  + c3']));
      run();
      expect(read(file)).toBe(v3.replace(/\n/g, '\r\n'));
    });

    it('adds and deletes files, and restores dotfile names', () => {
      fs.outputFileSync(
        path.join(payload, '0013/before/solid-api/old.ts'),
        'old\n',
      );
      fs.outputFileSync(
        path.join(payload, '0013/after/solid-api/dot.gitignore.template'),
        'dist\n',
      );
      fs.outputFileSync(
        path.join(payload, '0013/after/solid-api/dot.eslintrc.template.js'),
        'x\n',
      );
      expect(
        loadBoilerplateFiles(13, payload).map((entry) => entry.file),
      ).toEqual([
        'solid-api/.eslintrc.js',
        'solid-api/.gitignore',
        'solid-api/old.ts',
      ]);
      write('solid-api/old.ts', 'old\n');
      const mutation = boilerplateMutation(
        { id: 13, title: 't', why: 'w' },
        payload,
      );
      mutation.apply(context());
      expect(read('solid-api/.gitignore')).toBe('dist\n');
      expect(fs.existsSync(path.join(root, 'solid-api/old.ts'))).toBe(false);
      expect(mutation.detect(context()).state).toBe('applied');
    });
  });
});

import { spawnSync } from 'child_process';
import { uiSecurityEngine } from '../engines/ui-security';
import {
  editPackageJson,
  importsPackage,
  isBelow,
  readPackageJson,
  type PackageJson,
} from '../helpers/package-json';
import type { Mutation } from '../types';

const NODE = '>=22.12.0';

const BUMPS: Record<string, string> = {
  axios: '^1.22.0',
  bcrypt: '^6.0.0',
  handlebars: '^4.7.10',
  mailgen: '^2.0.38',
  nodemailer: '^10.6.7',
  puppeteer: '^26.1.0',
  typeorm: '^0.3.31',
  uuid: '^11.1.1',
};

/** Package to remove -> the package whose import means the project still needs it. */
const REMOVALS: Record<string, string> = {
  '@hapi/joi': '@hapi/joi',
  '@types/hapi__joi': '@hapi/joi',
  '@nestjs/mongoose': '@nestjs/mongoose',
  mongoose: 'mongoose',
  '@types/mongoose': 'mongoose',
  bson: 'bson',
  xlsx: 'xlsx',
  'swagger-ui-express': 'swagger-ui-express',
  'nest-cli': 'nest-cli',
  // These two packages now ship their own types.
  '@types/nodemailer': 'nodemailer',
  '@types/uuid': 'uuid',
};
const SHIPS_OWN_TYPES = ['@types/nodemailer', '@types/uuid'];

const OVERRIDES: Record<string, string | Record<string, string>> = {
  axios: '$axios',
  handlebars: '$handlebars',
  uuid: '$uuid',
  multer: '^2.5.0',
  'body-parser@^1': '^1.20.9',
  'js-yaml@^3': '^3.15.3',
  'js-yaml@^4': '^4.3.3',
  'lodash@^4': '^4.18.1',
  'ws@^8': '^8.23.2',
  'proxy-addr': '^2.0.8',
  qs: '^6.17.2',
  'cross-spawn': '^7.1.2',
  'follow-redirects': '^1.16.3',
  'form-data@^3': '^3.0.6',
  'form-data@^4': '^4.0.7',
  'nanoid@^3': '^3.3.20',
  postcss: '^8.5.35',
  'source-map-js': '^1.3.0',
  browserslist: '^4.29.6',
  'baseline-browser-mapping': '^2.11.44',
  'brace-expansion@^1': '^1.1.22',
  'brace-expansion@^2': '^2.1.8',
  'brace-expansion@^5': '^5.1.4',
  'minimatch@^9': '^9.0.9',
  'minimatch@^10': '^10.2.6',
  'glob@^10': '^10.5.0',
  'ajv@^8': '^8.20.0',
  'fast-uri': '^3.1.9',
  'picomatch@^4': '^4.0.7',
  'fast-xml-parser': '^5.12.1',
  'fast-xml-builder': '^1.3.2',
  fflate: '^0.8.4',
  tmp: '^0.2.7',
  terser: '^5.51.4',
  webpack: '^5.113.0',
  '@babel/core': '^7.29.19',
  'file-type': '^21.3.4',
  'css-what': '^8.1.0',
  '@nestjs/serve-static': { 'path-to-regexp': '^1.9.0' },
};

type Change = { text: string; apply: (pkg: PackageJson) => void };

function pendingChanges(pkg: PackageJson, apiDir: string): Change[] {
  const changes: Change[] = [];
  const sections = ['dependencies', 'devDependencies'] as const;

  for (const [name, range] of Object.entries(BUMPS)) {
    for (const section of sections) {
      const current = pkg[section]?.[name];
      if (!isBelow(current, range)) continue;
      changes.push({
        text: `${name}: ${current} -> ${range}`,
        apply: (p) => {
          p[section]![name] = range;
        },
      });
    }
  }

  for (const [name, importName] of Object.entries(REMOVALS)) {
    for (const section of sections) {
      if (!pkg[section]?.[name]) continue;
      if (!SHIPS_OWN_TYPES.includes(name) && importsPackage(apiDir, importName))
        continue;
      changes.push({
        text: `remove ${name}`,
        apply: (p) => {
          delete p[section]![name];
        },
      });
    }
  }

  const setOverride = (name: string, value: unknown) => (p: PackageJson) => {
    p.overrides = { ...p.overrides, [name]: value };
  };
  for (const [name, wanted] of Object.entries(OVERRIDES)) {
    const current = pkg.overrides?.[name];
    if (typeof wanted === 'object') {
      const own =
        typeof current === 'object' && current !== null
          ? (current as Record<string, string>)
          : {};
      const missing = Object.entries(wanted).filter(
        ([key, range]) => own[key] === undefined || isBelow(own[key], range),
      );
      if (missing.length) {
        changes.push({
          text: `override ${name} > ${missing.map(([key]) => key).join(', ')}`,
          apply: setOverride(name, { ...own, ...Object.fromEntries(missing) }),
        });
      }
      continue;
    }
    // "$axios" means "the version in dependencies", and npm rejects it when the project does not declare one.
    const value =
      wanted.startsWith('$') &&
      !pkg.dependencies?.[name] &&
      !pkg.devDependencies?.[name]
        ? BUMPS[name]
        : wanted;
    const outdated =
      typeof current === 'string' &&
      !current.startsWith('$') &&
      isBelow(current, BUMPS[name] ?? value);
    if (current === undefined || outdated)
      changes.push({
        text: `override ${name}: ${value}`,
        apply: setOverride(name, value),
      });
  }

  if (!pkg.engines?.node || isBelow(pkg.engines.node, NODE)) {
    changes.push({
      text: `engines.node: ${NODE}`,
      apply: (p) => {
        p.engines = { ...p.engines, node: NODE };
      },
    });
  }
  return changes;
}

const mutation: Mutation = {
  id: 10,
  title: 'API security bumps and overrides',
  why: 'Removes unused packages with known CVEs from solid-api and patches the rest, including all critical ones.',
  reinstall: ['solid-api'],
  minVersions: { '@solidxai/core': '0.1.24-beta.2' },
  retest: [
    'Login and password reset (bcrypt 6)',
    'Sending an email, with and without an attachment (nodemailer 10)',
    'PDF generation (puppeteer 26 downloads its own Chrome)',
    'File upload, import and export',
  ],
  detect: ({ apiDir }) => {
    const changes = pendingChanges(readPackageJson(apiDir), apiDir).map(
      ({ text }) => text,
    );
    return { state: changes.length ? 'ready' : 'applied', changes };
  },
  blockers: ({ nodeVersion }) =>
    uiSecurityEngine.meetsNode(nodeVersion, NODE)
      ? []
      : [`Node is ${nodeVersion}, but solid-api now needs ${NODE}`],
  apply: (ctx) => {
    editPackageJson(ctx, 'solid-api', (pkg) => {
      for (const change of pendingChanges(pkg, ctx.apiDir)) change.apply(pkg);
    });
  },
  verify: ({ apiDir, log }) => {
    const result = spawnSync('npm', ['audit', '--json'], {
      cwd: apiDir,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      shell: process.platform === 'win32',
    });
    let counts: Record<string, number> | undefined;
    try {
      counts = (
        JSON.parse(result.stdout) as {
          metadata?: { vulnerabilities?: Record<string, number> };
        }
      ).metadata?.vulnerabilities;
    } catch {
      // reported below
    }
    if (!counts)
      return [
        'npm audit returned no result for solid-api (offline, or no package-lock.json?)',
      ];
    log(
      `solid-api npm audit: ${counts.critical} critical, ${counts.high} high, ${counts.moderate} moderate, ${counts.low} low`,
    );
    if (counts.high)
      log(
        '  The high ones left are not covered by this baseline: run npm audit in solid-api for the list.',
      );
    return counts.critical
      ? [`solid-api still has ${counts.critical} critical vulnerabilities`]
      : [];
  },
};

export default mutation;
